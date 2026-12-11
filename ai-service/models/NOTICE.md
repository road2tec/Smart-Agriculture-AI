# Third-party model weights

## fruit_condition_mobilenetv3.pt
MobileNetV3-Large apple/banana ripeness and spoilage classifier, trained in the project owner's earlier FreshChain project.
Training data: Hugging Face "Carlosmg23/fruit-ripeness-12clases" (CC BY 4.0), derived from Roboflow Universe "Fruit Ripeness".

## apple_efficientnet_b0.tflite, apple_efficientnet_b0_labels.txt
Source: https://huggingface.co/thietnt/Fruit_Disease_EfficientNetB0 (model/ folder), published by user "thietnt" under the MIT licence declared on the model card.

## clip-vit-base-patch32 (downloaded by setup, not bundled)
Source: https://huggingface.co/openai/clip-vit-base-patch32, MIT licence (https://github.com/openai/CLIP).

## yolo11n.pt (fruit locator)
Source: https://github.com/ultralytics/assets/releases/tag/v8.3.0, AGPL-3.0 (https://ultralytics.com/license). Trained on COCO. Used only to find where a fruit is; it does not name diseases.
