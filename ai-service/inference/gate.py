"""Zero-shot fruit identification with pretrained CLIP.

The condition models only know apples/bananas, so they would happily label any object.
This gate decides whether the picture shows an apple, a banana or something else.
"""
import torch
from PIL import Image
from transformers import CLIPModel, CLIPProcessor

PROMPTS = {
    "apple": [
        "a photo of an apple fruit",
        "a close-up photo of a rotten apple",
        "a photo of an apple with dark spots and disease lesions",
        "a green apple",
        "a decaying brown apple",
    ],
    "banana": [
        "a photo of a banana",
        "a photo of a ripe yellow banana",
        "a green unripe banana",
        "a close-up photo of a rotten black banana",
        "an overripe banana with brown spots",
    ],
    "other": [
        "a photo of an orange or citrus fruit",
        "a photo of a tomato",
        "a photo of a pomegranate",
        "a photo of a strawberry",
        "a photo of a mango",
        "a photo of an onion",
        "a photo of a bell pepper",
        "a photo of a peach or a plum",
        "a photo of a green leaf",
        "a photo of a person or a human face",
        "a photo of a human hand",
        "a photo of an animal",
        "a photo of a room with furniture",
        "a photo of an electronic device",
        "a photo of a document with text",
        "a photo of an empty wall or table",
        "a photo of a red ball or a round plastic object",
    ],
}


class FruitGate:
    def __init__(self, model_dir):
        self.model = CLIPModel.from_pretrained(str(model_dir), local_files_only=True).eval()
        self.processor = CLIPProcessor.from_pretrained(str(model_dir), local_files_only=True)
        self.groups = [group for group, prompts in PROMPTS.items() for _ in prompts]
        texts = [prompt for prompts in PROMPTS.values() for prompt in prompts]
        tokens = self.processor(text=texts, return_tensors="pt", padding=True)
        with torch.inference_mode():
            self.text = self._normalise(self.model.text_projection(self.model.text_model(**tokens).pooler_output))

    @staticmethod
    def _normalise(features):
        return features / features.norm(dim=-1, keepdim=True)

    def scores(self, images: list[Image.Image]) -> list[dict[str, float]]:
        """Group probabilities for each image (batched, so several regions cost little more than one)."""
        pixels = self.processor(images=images, return_tensors="pt")["pixel_values"]
        with torch.inference_mode():
            vision = self.model.vision_model(pixel_values=pixels).pooler_output
            features = self._normalise(self.model.visual_projection(vision))
            probabilities = (self.model.logit_scale.exp() * features @ self.text.T).softmax(dim=-1)
        results = []
        for row in probabilities.tolist():
            totals = {group: 0.0 for group in PROMPTS}
            for group, probability in zip(self.groups, row):
                totals[group] += probability
            results.append(totals)
        return results
