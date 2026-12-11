"""Track C inference for the app: one 4-bit Qwen2.5-VL base, two LoRA adapters.

Reuses the repo's Track B/C code paths exactly:
  - prompt + parser from bd_usbench.models.vlm.prompts (organ task), and the
    organ-conditioned Task 2a question from notebooks/full_benchmark_kaggle.ipynb
    (same phrasing, verbatim);
  - model loading mirrors bd_usbench.models.vlm.qwen.QwenVLM (NF4 4-bit, bf16
    compute, device_map=auto, eval-time processor pixel bounds 224²..768²).

Difference from QwenVLM: both adapters (Task 1 organ, Task 2a finding) are
attached to the same base model and switched per call with PEFT set_adapter,
and generation returns real token probabilities so the UI can show an honest
"model score" (geometric mean of chosen-token probabilities). No probability
is ever invented: mock mode and parse failures return None.
"""

from __future__ import annotations

import math
import random
import threading
import time
from pathlib import Path

from sonar_app import config

FINDING_CLASSES = ["abnormal", "normal"]  # sorted, as in the benchmark's task2a

# organs used only by SONAR_MOCK=1; the real list comes from classes.json
_MOCK_ORGANS = ["liver", "gallbladder", "kidney", "uterus", "ovary", "breast",
                "thyroid", "fetal_head", "other"]


def finding_question(organ: str | None) -> str:
    """Task 2a question, same phrasing as task2_question() in the benchmark
    notebook; the organ comes from the step-1 prediction (None if unparsed)."""
    from bd_usbench.models.vlm.prompts import organ_display_name

    options = ", ".join(organ_display_name(c) for c in FINDING_CLASSES)
    lead = (
        f"This is a B-mode ultrasound image of the {organ_display_name(organ)}. "
        if organ
        else "This is a B-mode ultrasound image. "
    )
    return (
        lead + "Does it show any abnormal finding? "
        f"Answer with exactly one option from this list and nothing else: {options}."
    )


class ModelService:
    """Loads the model once; predict() is called only from the worker thread."""

    def __init__(self) -> None:
        self.status = "mock" if config.MOCK else "not_loaded"  # not_loaded|loading|ready|failed|mock
        self.error: str | None = None
        self.organ_classes: list[str] = []
        self.organ_adapter: str | None = None
        self.finding_adapter: str | None = None
        self.finding_mode = "mock" if config.MOCK else "zero_shot"  # lora|zero_shot|mock
        self._model = None
        self._processor = None
        self._is_peft = False
        self._lock = threading.Lock()

    # ---------------------------------------------------------------- loading

    def load(self) -> None:
        if config.MOCK:
            self.organ_classes = config.load_organ_classes() or _MOCK_ORGANS
            print("[sonar] SONAR_MOCK=1 — model not loaded, fake predictions")
            return
        self.status = "loading"
        try:
            self._load_real()
            self.status = "ready"
        except Exception as exc:  # surfaced via /api/health
            self.status = "failed"
            self.error = f"{type(exc).__name__}: {exc}"
            raise

    def _load_real(self) -> None:
        import torch
        from transformers import AutoModelForImageTextToText, AutoProcessor

        self.organ_classes = config.load_organ_classes()
        if not self.organ_classes:
            raise RuntimeError(
                "classes.json not found — attach the benchmark run output "
                "(artifacts/classes.json) or set SONAR_CLASSES_JSON."
            )
        self.organ_adapter = config.organ_adapter_dir()
        self.finding_adapter = config.finding_adapter_dir()
        if not self.organ_adapter:
            raise RuntimeError(
                "Track C organ adapter not found under /kaggle/input — attach "
                "the benchmark output or set SONAR_ORGAN_ADAPTER."
            )

        quantization_config = None
        if torch.cuda.is_available():
            from transformers import BitsAndBytesConfig

            # identical to QwenVLM / the eval runs
            quantization_config = BitsAndBytesConfig(
                load_in_4bit=True,
                bnb_4bit_compute_dtype=torch.bfloat16,
                bnb_4bit_quant_type="nf4",
                bnb_4bit_use_double_quant=True,
            )

        # same eval-time pixel bounds as QwenVLM defaults (224² .. 768²)
        self._processor = AutoProcessor.from_pretrained(
            config.MODEL_NAME, min_pixels=224 * 224, max_pixels=768 * 768
        )
        self._model = AutoModelForImageTextToText.from_pretrained(
            config.MODEL_NAME,
            torch_dtype=torch.bfloat16 if torch.cuda.is_available() else torch.float32,
            quantization_config=quantization_config,
            device_map="auto" if torch.cuda.is_available() else None,
        )

        from peft import PeftModel

        self._model = PeftModel.from_pretrained(
            self._model, self.organ_adapter, adapter_name="organ"
        )
        self._is_peft = True
        print(f"[sonar] organ adapter: {self.organ_adapter}")
        if self.finding_adapter:
            self._model.load_adapter(self.finding_adapter, adapter_name="finding")
            self.finding_mode = "lora"
            print(f"[sonar] finding adapter: {self.finding_adapter}")
        else:
            self.finding_mode = "zero_shot"
            print("[sonar] no task2a adapter found — finding runs zero-shot on the base model")
        self._model.eval()
        print(f"[sonar] model ready: {config.MODEL_NAME} "
              f"({len(self.organ_classes)} organ classes)")

    # ------------------------------------------------------------- generation

    def _generate(self, image_path: str, question: str, adapter: str | None,
                  max_new_tokens: int = 16) -> tuple[str, float | None]:
        """Greedy decode (same as QwenVLM.generate) + chosen-token probabilities.

        Returns (raw_text, model_score). model_score is the geometric mean of
        the probabilities of the tokens actually generated — a real quantity
        from the softmax, not a calibrated confidence.
        """
        import torch
        from qwen_vl_utils import process_vision_info

        from bd_usbench.models.vlm.qwen import build_messages

        if self._is_peft:
            if adapter:
                self._model.set_adapter(adapter)
            ctx = self._model.disable_adapter() if adapter is None else _nullcontext()
        else:
            ctx = _nullcontext()

        messages = build_messages(Path(image_path), question)
        text = self._processor.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=True
        )
        image_inputs, _ = process_vision_info(messages)
        inputs = self._processor(
            text=[text], images=image_inputs, padding=True, return_tensors="pt"
        ).to(self._model.device)
        with torch.no_grad(), ctx:
            out = self._model.generate(
                **inputs,
                max_new_tokens=max_new_tokens,
                do_sample=False,
                output_scores=True,
                return_dict_in_generate=True,
            )
        gen = out.sequences[:, inputs["input_ids"].shape[1]:]
        raw = self._processor.batch_decode(
            gen, skip_special_tokens=True, clean_up_tokenization_spaces=True
        )[0].strip()
        logps = []
        for step, logits in enumerate(out.scores):
            tok = int(gen[0, step])
            logps.append(
                torch.log_softmax(logits[0].float(), dim=-1)[tok].item()
            )
        score = math.exp(sum(logps) / len(logps)) if logps else None
        return raw, score

    # ------------------------------------------------------------- prediction

    def predict(self, image_path: str) -> dict:
        """Organ then finding for one image. Called from the worker thread only."""
        if config.MOCK:
            return self._predict_mock()

        from bd_usbench.models.vlm.prompts import build_vlm_question, parse_vlm_answer

        with self._lock:
            organ_raw, organ_score = self._generate(
                image_path, build_vlm_question(self.organ_classes), adapter="organ"
            )
            organ = parse_vlm_answer(organ_raw, self.organ_classes)

            finding_adapter = "finding" if self.finding_mode == "lora" else None
            finding_raw, finding_score = self._generate(
                image_path, finding_question(organ), adapter=finding_adapter
            )
            finding = parse_vlm_answer(finding_raw, FINDING_CLASSES)

        return {
            "organ": organ,
            "organ_raw": organ_raw,
            "organ_score": organ_score,
            "finding": finding,
            "finding_raw": finding_raw,
            "finding_score": finding_score,
            "finding_mode": self.finding_mode,
        }

    def _predict_mock(self) -> dict:
        time.sleep(1.0)
        organ = random.choice(self.organ_classes or _MOCK_ORGANS)
        finding = random.choices(FINDING_CLASSES, weights=[0.35, 0.65])[0]
        return {
            "organ": organ,
            "organ_raw": f"{organ.replace('_', ' ')} (mock)",
            "organ_score": None,  # never invent a probability
            "finding": finding,
            "finding_raw": f"{finding} (mock)",
            "finding_score": None,
            "finding_mode": "mock",
        }

    # ----------------------------------------------------------------- status

    def gpu_info(self) -> dict | None:
        try:
            import torch

            if not torch.cuda.is_available():
                return None
            free, total = torch.cuda.mem_get_info(0)
            return {
                "name": torch.cuda.get_device_name(0),
                "mem_used_gb": round((total - free) / 1e9, 2),
                "mem_total_gb": round(total / 1e9, 2),
            }
        except Exception:
            return None

    def info(self) -> dict:
        return {
            "status": self.status,
            "error": self.error,
            "mock": config.MOCK,
            "model_name": None if config.MOCK else config.MODEL_NAME,
            "organ_adapter": self.organ_adapter,
            "finding_adapter": self.finding_adapter,
            "finding_mode": self.finding_mode,
            "organ_classes": self.organ_classes,
        }


class _nullcontext:
    def __enter__(self):
        return None

    def __exit__(self, *exc):
        return False
