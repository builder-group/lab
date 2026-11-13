# SelfieMirror for iPhone

Align handheld mirror photos and export a video or aligned images. Editing and mirror detection run on the device. Projects save locally.

## Run

Requires Xcode 27, XcodeGen, CocoaPods and Python 3. The app supports iOS 18 and later.

```sh
./Scripts/bootstrap.sh
open SelfieMirror.xcworkspace
```

Select the SelfieMirror scheme, your signing team and a device. Use Release when checking performance. The bundle identifier is `com.buildergroup.selfiemirror`.

`project.yml` generates the checked-in Xcode project. After changing the source tree, run `xcodegen generate` and `pod install`. Bootstrap downloads the pinned model and verifies its SHA-256 values. Pods and model binaries are ignored.

## Workflow

1. Choose photos and outline each mirror, using automatic fitting or manual adjustment. Next advances through the photos. Finish adds the batch to the project. Try sample photos uses the same setup with four travel photos.
2. In the video preview, position and resize the shared circle to align all included photos. Set the aspect ratio and time per photo, then preview the sequence.
3. Open Photos to edit, reorder, exclude or add photos. Back returns to the video preview.
4. Share saves a silent 1080p/30 fps video or aligned photos. Only included photos are exported.

Projects save automatically. Photo edits use Cancel and Done. Interrupted import setup resumes when the project is reopened.

## Development

- [Architecture](docs/architecture.md): ownership, persistence, rendering and resource limits
- [UX](docs/ux.md): navigation and editing behavior
- [Validation](docs/validation.md): checks and device testing
- [Assets](docs/assets.md): artwork and model sources
- [App Store listing](docs/app-store.md): product-page text and review instructions

## Scope

Each project supports up to 30 photos, one shared photo duration, and 9:16, 4:5 or 1:1 output. Cropping preserves the source image. Uncovered output regions remain black.

Selecting iCloud-only photos can require a download. App data can be included in device backups.
