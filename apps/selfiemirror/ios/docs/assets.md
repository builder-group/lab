# Assets

| Asset                                        | Source                                                             |
| -------------------------------------------- | ------------------------------------------------------------------ |
| `Resources/Brand/sm_logo.svg`                | Supplied SelfieMirror logo                                         |
| App icon                                     | Rendered from the logo by `Scripts/GenerateAppIcon.swift`          |
| `Resources/Assets.xcassets/Welcome.imageset` | Welcome illustration composed from the travel sample images        |
| `Resources/Samples/travel-*.png`             | Four AI-generated illustrated travel photos for the sample project |
| `Tests/Fixtures`                             | Four supplied development photos, included only in test targets    |

SAM 2 Hiera tiny ONNX exports come from [shubham0204/sam2-onnx-models](https://huggingface.co/shubham0204/sam2-onnx-models) at revision `83ff27a7922d8473ea93ca5baee5bd63dcde919c`. `Scripts/prepare-assets.py` pins download hashes. `Podfile.lock` pins ONNX Runtime.

`Resources/PrivacyInfo.xcprivacy` records app privacy declarations and required-reason API use. Keep it aligned with storage, preferences and runtime behavior.
