# Validation

Run from the iOS app directory. Use an installed simulator or a connected iPhone.

| Scheme               | Purpose                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `SelfieMirror`       | Default fast checks for persistence, editing, geometry, export, playback and resource lifetime |
| `SelfieMirrorUI`     | Native import, navigation, gallery, editing, sharing, Settings and large-text flows            |
| `SelfieMirrorDevice` | Real model fitting, cache reuse, CPU and retained-memory measurements                          |

## Routine checks

```sh
xcrun swift-format lint --strict --recursive SelfieMirror Tests UITests
xcodebuild -workspace SelfieMirror.xcworkspace -scheme SelfieMirror \
  -configuration Release -destination 'platform=iOS Simulator,name=iPhone 17 Pro' \
  ENABLE_TESTABILITY=YES CODE_SIGNING_ALLOWED=NO test
```

The default scheme excludes real model execution, process benchmarks and Photos writes. Keep deterministic geometry, lifecycle and stale-result regressions here. `ResourceTests` covers import overlap and preparation limits. `SAMResourceTests` covers cache invalidation and resource-release races without loading a model.

## Model fitting

Use `SelfieMirrorDevice` to run the bundled-model regression on a simulator or iPhone. It checks the four packaged photos and reuse of cached embeddings. Run this check when changing prompt construction, mask interpretation, fitting or model assets:

```sh
xcodebuild -workspace SelfieMirror.xcworkspace -scheme SelfieMirrorDevice \
  -configuration Release -destination 'platform=iOS Simulator,name=iPhone 17 Pro' \
  ENABLE_TESTABILITY=YES CODE_SIGNING_ALLOWED=NO \
  -only-testing:SelfieMirrorTests/DetectionTests/testBundledModelRefinesProvidedPhotosAndReusesEmbedding test
```

### Local image datasets

`DetectionTests/testLocalMirrorDataset` reads an opt-in JSON manifest. On the simulator, image paths refer to files on the host Mac. Keep source images, labels and results in ignored local storage or outside the repository. They are not required for routine checks or packaged with the app.

Each sample contains a name, an absolute image path, a reference circle and one or more guide placements. Circles use normalized `x` and `y`. `radius` is relative to image width. Use `null` for a reference when no mirror is present.

```json
[
  {
    "name": "mirror-with-offset-guide",
    "path": "/absolute/path/mirror.jpg",
    "reference": { "x": 0.5, "y": 0.5, "radius": 0.2 },
    "guides": [{ "x": 0.55, "y": 0.48, "radius": 0.23 }]
  },
  {
    "name": "no-mirror",
    "path": "/absolute/path/background.jpg",
    "reference": null,
    "guides": [{ "x": 0.5, "y": 0.5, "radius": 0.28 }]
  }
]
```

Run the dataset test with an absolute manifest path:

```sh
TEST_RUNNER_SELFIEMIRROR_MIRROR_SAMPLES=/absolute/path/samples.json \
  xcodebuild -workspace SelfieMirror.xcworkspace -scheme SelfieMirrorDevice \
  -configuration Release -destination 'platform=iOS Simulator,name=iPhone 17 Pro' \
  ENABLE_TESTABILITY=YES CODE_SIGNING_ALLOWED=NO \
  -only-testing:SelfieMirrorTests/DetectionTests/testLocalMirrorDataset test
```

Use varied mirror sizes, guide offsets, occlusion, lighting and no-mirror scenes. Each guide is a separate attempt. The test reports accepted circles and cases that keep the manual outline. It requires:

- No accepted circle in a no-mirror sample.
- At least 80% of positive attempts with combined center and radius error at most 15% of the reference radius. Center error is measured in source pixels before normalization by the radius.
- Combined error below 40% for every accepted positive result, preventing large snaps from being hidden by the aggregate score.

The packaged photos and hand-labeled development frames do not establish accuracy on arbitrary photos. Use held-out images to assess generalization. Store measurements with the change or in local results, rather than adding session logs to these instructions.

## Native UI

Prepare the simulator's Photos library once:

```sh
xcrun simctl addmedia <simulator-id> Tests/Fixtures/*.png
xcrun simctl privacy <simulator-id> grant photos-add com.buildergroup.selfiemirror
xcodebuild -workspace SelfieMirror.xcworkspace -scheme SelfieMirrorUI \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro' \
  -parallel-testing-enabled NO CODE_SIGNING_ALLOWED=NO test
```

Use `-only-testing:SelfieMirrorUITests/EditorFlowTests/<method>` for affected flows. UI tests use a separate project library. Save tests add generated media to Photos. Set `TEST_RUNNER_SELFIEMIRROR_CAPTURE_SCREENSHOTS=1` for review captures. Routine runs rely on failure attachments and do not pause for screenshots.

## Physical device

Run `SelfieMirrorDevice` in Release on a connected iPhone:

```sh
xcodebuild -workspace SelfieMirror.xcworkspace -scheme SelfieMirrorDevice \
  -destination 'platform=iOS,id=<device-id>' ENABLE_TESTABILITY=YES test
```

The Photos-save regression remains opt-in because it creates a test video and image. Add `TEST_RUNNER_SELFIEMIRROR_VALIDATE_PHOTO_LIBRARY=1` and select `-only-testing:SelfieMirrorTests/PhotoLibrarySaveTests` to run it.

Measure without mirroring when comparing performance. Separate cold preparation from cached fitting. `DetectionTiming` records inference and circle-fitting durations. It excludes image loading, model session creation, debounce and scheduling. Measure release-to-result elapsed time separately when assessing the first-fit experience or changing preloading. CPU, memory and scheduling measurements vary with device load.

Check background recovery, repeated imports and edits, existing-project preservation, small screens, large text, VoiceOver and Reduce Motion. Keep result bundles and captures in ignored `Validation/` or external temporary storage. Record results with the change rather than adding session logs here.
