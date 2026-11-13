# Architecture

Routes own navigation and presentation. Modules own editing behavior and do not depend on routes. Shared runtime resources live in Environment. Views contains UI reused across routes or modules.

## Ownership

| Owner                  | Responsibility                                 |
| ---------------------- | ---------------------------------------------- |
| `SelfieMirrorApp`      | Project library and one shared `SAMDetector`   |
| `PhotoEditPreferences` | Persisted automatic-fitting preference         |
| `ProjectSession`       | Open document, imports, saves and preloading   |
| `PlaybackController`   | Playhead, playback and selected photo          |
| `PhotoEditSession`     | Local photo edits, refinement and undo history |
| `ProjectStorage`       | Atomic document and file persistence           |
| `PhotoRepository`      | Image decoding and display caches              |
| `MovieExporter`        | Video rendering and encoding                   |

Observable UI state belongs to the main actor. Decoding, storage, inference and encoding have separate actor owners. Playback time changes independently of the document so each tick does not refresh the whole editor.

`WorkspaceRoute` shares picker and photo-editor state with its pushed Photos destination. Only the visible destination hosts presentations, import observers and resource notifications. Photo edits remain local until Done or Next. Setup keeps one presentation across Next while each photo gets its own editing session.

Canvas and timeline gestures take priority over navigation only for touches inside the visible editor. They must not install permanent failure dependencies on navigation gestures, which would interfere with Back in later screens.

## Persistence

```text
Application Support/SelfieMirror/projects/<project UUID>/
├── project.json
└── photos/
    ├── <photo UUID>.jpg
    └── <photo UUID>-original.<extension>
```

UUIDs remain stable through editing and reordering. Only included photos participate in playback and export. Excluded photos and their files remain in the project.

Editor preferences live in UserDefaults independently of project documents. `PhotoEditPreferences` shares the automatic-fitting preference across the editor and speculative preparation. Replaying tips preserves active editing state.

Storage validates manifests and writes atomically. Unreadable projects are preserved. Modification times prevent older saves from replacing newer snapshots. Deleted IDs reject queued writes. A failed save or deletion when closing retains the open session for retry.

Imports request originals one at a time, preserve their bytes and produce upright working images. Pending photos and the setup index are persisted separately from accepted photos. Each Next saves progress. Finish accepts the batch. Missing pending keys in older manifests decode to an empty batch.

Removing photos first saves the changed document. Files are deleted only after checking references in both saved and current state. Failed imports clean files created before staging.

## Geometry and rendering

Source mirror centers are normalized in the upright working image. Source radius is relative to its width. Rotation, flipping and cropping preserve these coordinates. `PhotoGeometry` maps the source circle into the oriented image and crop. `PhotoCrop` is normalized in the rotated bounding image. The target circle is normalized in the output frame, with radius relative to output width.

Preview and export share `PhotoGeometry`. Preview updates image-layer transforms during interaction. Export draws through `PhotoRenderer`. Straightening keeps the crop inside the rotated source. Flipping and quarter turns preserve the selected source region and are single undoable edits. Viewing zoom does not change photo edits.

Playback uses elapsed clock time and loops without encoding. Photo duration is quantized to 30 fps for playback and export. Interaction revisions prevent a completed page swipe from overriding a newer seek.

Export reads retained originals at a bounded resolution. Each photo is rendered once and its pixel buffer is reused for the held frames. Output is silent H.264 at 1080p/30 fps. Temporary exports are removed after failure, saving or sharing.

`PhotoLibraryWriter` isolates Photos transactions from UI state. Export waits for the transaction before removing temporary files.

## Mirror detection

`SAMDetector` owns model inputs, prompt variants and candidate selection. `MaskCircleFitter` owns silhouette processing and circle geometry. `PhotoEditSession` decides when to fit and rejects cancelled or stale results.

The detector converts the source outline into pixel coordinates at the output-mask resolution. It compares a box prompt, a box with a foreground center point, and a box with center and background corner points. All variants reuse the same image embedding. Accepted circles return to normalized source coordinates, with radius relative to image width.

The pinned decoder returns interpolated 0–255 masks. Thresholding at the midpoint and filling enclosed reflection holes leaves the outer silhouette for circle fitting. The fitter measures boundary support, angular coverage and overlap with the filled mask. These checks and the model's predicted mask quality reject weak candidates. The manual guide limits displacement and size changes and influences candidate ranking. Rejected fits preserve the manual outline.

Keep model-specific preprocessing and output interpretation in the detector and encoder. When replacing the model export, verify those contracts against the pinned asset source in [Assets](assets.md). Geometric acceptance belongs in the fitter. Exact thresholds and ranking weights stay in code.

## Resource lifetime

Display decoding and mirror preparation are separate. `prepare` loads the encoder on demand and caches image features without fitting an outline. The decoder loads on the first `detect` call. Embeddings are keyed by photo ID and describe the upright working image, so outline and crop edits reuse them.

| Owner                          | Photo prepared  | Trigger                                                                        |
| ------------------------------ | --------------- | ------------------------------------------------------------------------------ |
| `ProjectSession` import        | First new photo | Working image saved, while later photos load. Import never waits for inference |
| `PhotoEditSession`             | Current photo   | Editor entry or resume                                                        |
| `PhotoEditSession` preloading  | One next photo  | Current preparation or fitting finishes, followed by an idle pause             |
| `ProjectSession` video preview | Selected photo  | Playback and scrubbing stop, followed by an idle pause                         |

All preparation requires Auto-fit to be enabled. Current-photo preparation in the editor serves an explicit editing session. The other preparation is speculative and also requires Low Power Mode to be off, nominal thermal state and no session memory constraint. Interaction cancels queued speculative work. Import failure, cancellation and backgrounding do the same.

The detector has one encoder, one decoder and a two-entry embedding cache. Separate encoder and decoder executors allow a cached refinement during next-photo encoding. Cold encodes serialize and recheck the cache. Tensor values shared across executors are immutable. ONNX threads do not spin while idle and the CPU arena is disabled to limit retained memory.

An active ONNX call cannot be interrupted. Completed encodes may populate the cache after task cancellation, but resource generations reject queued work and late embeddings after resource release. Cancellation and edit revisions reject late fitting results. Cancelled preparation clears progress without reporting a model failure. Undo and redo do not start refinement. Done accepts the visible outline without waiting for inference.

Gallery entry suspends playback and preloading. Backgrounding and memory warnings release model resources and decoded caches. Memory warnings also cancel queued photo preparation without changing the manual outline. Displayed views may still retain pixels. Returning to editing prepares resources on demand.

Temporary view disappearance suspends a photo session. Only acceptance, cancellation and removal stop it. Project exit cancels and awaits the session's import task before saving changes or removing an unfinished project.
