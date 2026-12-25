"""CLIP vectors for SVG Owl.

Child process of server/clip.mjs: one JSON request per line on stdin, one answer per line on
stdout. No network port; the model is read from disk (offline once installed).
  {"id": 1, "type": "texts", "texts": ["an owl"]}
  {"id": 2, "type": "images", "images": [{"path": "/…/x.png", "background": "white"}]}
Answer: {"id": 1, "vectors": ["<base64 float32>", …]} (null for an unreadable picture).
"""
import base64
import json
import os
import sys

# Libraries sometimes write to stdout: keep it for the answers.
output = os.fdopen(os.dup(1), "w", encoding="utf-8")
os.dup2(2, 1)

import open_clip  # noqa: E402
import torch  # noqa: E402
from PIL import Image  # noqa: E402

MODEL, WEIGHTS = "xlm-roberta-base-ViT-B-32", "laion5b_s13b_b90k"
BACKGROUNDS = {"white": (255, 255, 255), "dark": (85, 85, 85)}

torch.set_num_threads(max(1, (os.cpu_count() or 4) // 2))
model, _, prepare = open_clip.create_model_and_transforms(MODEL, pretrained=WEIGHTS)
model.eval()
tokenize = open_clip.get_tokenizer(MODEL)


def square(path, background):
    """Picture on a plain background, centered in a square: the model's crop cuts nothing off."""
    image = Image.open(path).convert("RGBA")
    side = int(max(image.size) * 1.1)
    color = BACKGROUNDS.get(background, BACKGROUNDS["white"])
    canvas = Image.new("RGBA", (side, side), color + (255,))
    canvas.alpha_composite(image, ((side - image.width) // 2, (side - image.height) // 2))
    return prepare(canvas.convert("RGB"))


def encode(v):
    v = torch.nn.functional.normalize(v, dim=-1).float().numpy()
    return [base64.b64encode(x.astype("<f4").tobytes()).decode() for x in v]


@torch.inference_mode()
def answer(request):
    if request["type"] == "texts":
        return encode(model.encode_text(tokenize(request["texts"])))
    images, places = [], []
    for i, d in enumerate(request["images"]):
        try:
            images.append(square(d["path"], d.get("background")))
            places.append(i)
        except Exception as err:  # an unreadable picture does not stop the batch
            print(f"{d['path']}: {err}", file=sys.stderr)
    vectors = [None] * len(request["images"])
    if images:
        for i, v in zip(places, encode(model.encode_image(torch.stack(images)))):
            vectors[i] = v
    return vectors


for line in sys.stdin:
    if not line.strip():
        continue
    request = json.loads(line)
    try:
        response = {"id": request["id"], "vectors": answer(request)}
    except Exception as err:
        response = {"id": request["id"], "error": str(err)}
    print(json.dumps(response), file=output, flush=True)
