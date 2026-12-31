"""Compute device selection."""

import gc
import logging

log = logging.getLogger(__name__)


def resolve_device(requested: str) -> str:
    """Return "cuda" only if a real computation works on it, otherwise "cpu"."""
    if requested == "cpu":
        return "cpu"
    try:
        import ctranslate2
        import torch

        if not torch.cuda.is_available():
            reason = "PyTorch does not see any CUDA device"
        elif ctranslate2.get_cuda_device_count() == 0:
            reason = "CTranslate2 does not see any CUDA device"
        else:
            torch.ones(8, device="cuda").sum().item()
            log.info("Using GPU: %s", torch.cuda.get_device_name())
            return "cuda"
    except (ImportError, RuntimeError) as error:
        reason = str(error)
    level = logging.WARNING if requested == "cuda" else logging.INFO
    log.log(level, "Using the CPU: %s", reason)
    return "cpu"


def release_memory() -> None:
    """Free the memory of models that are no longer referenced."""
    import torch

    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
