"""The Space's own app on a machine without a graphics card, for testing.

Same model, same prompt, same code. The one difference: the instructions and
knowledge are read once and remembered, because on a CPU that takes minutes.
"""

import copy
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[2] / "space"))

import torch  # noqa: E402

import app  # noqa: E402
from counterpart import SYSTEM  # noqa: E402
from transformers import DynamicCache  # noqa: E402


def ids(question: str) -> torch.Tensor:
    messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": question}]
    return app.tokenizer.apply_chat_template(messages, return_tensors="pt", return_dict=True)["input_ids"]


one, two = ids("One"), ids("Different")
shared = next(i for i in range(one.shape[1]) if one[0, i] != two[0, i])
start = one[:, :shared]
memory = DynamicCache(config=app.model.config)
with torch.inference_mode():
    app.model(input_ids=start, past_key_values=memory, use_cache=True, logits_to_keep=1)
generate = app.model.generate


def remembering(**inputs):
    given = inputs["input_ids"]
    assert torch.equal(given[:, :shared], start), "the prompt no longer starts with the system message"
    return generate(**inputs, cache=copy.deepcopy(memory))


app.model.generate = remembering
print(f"Remembering the first {shared} tokens", flush=True)
app.demo.launch(show_error=True, ssr_mode=False, run_history=False)
