"""Papi's AI counterpart: an open model, answering inside this Space."""

import os

# Before torch, so ZeroGPU can prepare it.
import spaces

import threading

import gradio as gr
import torch
from transformers import (
    AutoModelForCausalLM,
    AutoTokenizer,
    StoppingCriteria,
    StoppingCriteriaList,
    TextIteratorStreamer,
)

from counterpart import MAX_VISITOR, Limits, Refused, read_turns, visitor

MODEL = os.environ.get("MODEL_ID", "Qwen/Qwen3-4B-Instruct-2507")
MAX_NEW_TOKENS = 240
# What one answer may ask of a visitor's free daily GPU time. Only the seconds
# really used are charged, but a visitor with less than this left is refused.
GPU_SECONDS = 15

ZERO = bool(os.environ.get("SPACES_ZERO_GPU"))
DEVICE = "cuda" if ZERO or torch.cuda.is_available() else "cpu"

tokenizer = AutoTokenizer.from_pretrained(MODEL)
model = AutoModelForCausalLM.from_pretrained(MODEL, dtype=torch.bfloat16).to(DEVICE).eval()

limits = Limits()


class Stopped(StoppingCriteria):
    def __init__(self, flag: threading.Event):
        self.flag = flag

    def __call__(self, input_ids, scores, **_):
        return torch.full((input_ids.shape[0],), self.flag.is_set(), device=input_ids.device)


@spaces.GPU(duration=GPU_SECONDS)
def think(messages: list[dict]):
    """Yields the answer so far, a little longer each time."""
    inputs = tokenizer.apply_chat_template(
        messages, add_generation_prompt=True, return_tensors="pt", return_dict=True
    ).to(model.device)
    # Without a graphics card, reading the question alone can take minutes.
    patience = 60 if DEVICE == "cuda" else None
    streamer = TextIteratorStreamer(tokenizer, skip_prompt=True, skip_special_tokens=True, timeout=patience)
    flag = threading.Event()
    failure: list[BaseException] = []

    def run():
        try:
            with torch.inference_mode():
                model.generate(
                    **inputs,
                    streamer=streamer,
                    max_new_tokens=MAX_NEW_TOKENS,
                    do_sample=True,
                    temperature=0.5,
                    top_p=0.8,
                    top_k=20,
                    repetition_penalty=1.03,
                    stopping_criteria=StoppingCriteriaList([Stopped(flag)]),
                )
        except BaseException as error:  # noqa: BLE001 - reported below, never swallowed
            failure.append(error)
            streamer.end()

    worker = threading.Thread(target=run, daemon=True)
    worker.start()
    text = ""
    try:
        for piece in streamer:
            if piece:
                text += piece
                yield text
    finally:
        # The visitor interrupted: stop spending their GPU time.
        flag.set()
        worker.join(timeout=10)
    if failure:
        raise failure[0]


def reply(turns: list[dict], request: gr.Request) -> str:
    """The one thing this Space does. `turns` is [{"who": "visitor" | "ai", "text": "..."}]."""
    # The return type is not decoration: without it Gradio discards the answer.
    try:
        messages = read_turns(turns)
        limits.take(visitor(request))
    except Refused as refused:
        raise gr.Error(str(refused), print_exception=False) from None
    # ZeroGPU raises its own error, with the reset time, when a quota runs out.
    yield from think(messages)


def chat(message: str, history: list[dict], request: gr.Request):
    """The plain chat on the Space's own page."""

    def words(content):
        return content if isinstance(content, str) else " ".join(c.get("text", "") for c in content if isinstance(c, dict))

    turns = [{"who": "visitor" if h["role"] == "user" else "ai", "text": words(h["content"])} for h in history]
    yield from reply([*turns, {"who": "visitor", "text": message}], request)


with gr.Blocks(title="Papi's AI counterpart", analytics_enabled=False) as demo:
    gr.Markdown(
        "# Papi's AI counterpart\n"
        "Ask about Papi Raborife's work. This is an AI, not Papi, and it can be wrong. Nothing you write is stored."
    )
    gr.ChatInterface(
        chat,
        textbox=gr.Textbox(placeholder="Ask me anything", max_length=MAX_VISITOR, show_label=False),
        examples=["Who is Papi?", "What is his UX philosophy?", "What projects has he worked on?"],
        cache_examples=False,
        api_visibility="private",
    )
    gr.api(reply, api_name="reply", concurrency_limit=2)

demo.queue(max_size=20)

if __name__ == "__main__":
    # Without run_history=False, Gradio keeps every conversation in the visitor's browser.
    demo.launch(show_error=True, ssr_mode=False, run_history=False, footer_links=[])
