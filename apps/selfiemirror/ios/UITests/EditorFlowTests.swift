import XCTest

@MainActor
final class EditorFlowTests: XCTestCase {
    override func setUpWithError() throws { continueAfterFailure = false }

    func testSamplePhotosTeachMirrorSetupBeforeOpeningTheVideo() {
        let app = XCUIApplication()
        app.launchArguments = ["--uitesting", "--reset-test-library"]
        app.launch()
        let sample = app.buttons["try-sample-photos"]
        XCTAssertTrue(sample.waitForExistence(timeout: 10))
        XCTAssertTrue(sample.isHittable)
        XCTAssertGreaterThanOrEqual(sample.frame.height, 44)
        XCTAssertGreaterThanOrEqual(sample.frame.minY, app.buttons["Choose Photos"].frame.maxY)
        capture(app, "47-WelcomeSamplePhotos")
        sample.tap()
        XCTAssertTrue(app.buttons["accept-photo-edit"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.staticTexts["Outline the mirror"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.otherElements["Mirror outline"].exists)
        XCTAssertTrue(
            app.descendants(matching: .any).matching(identifier: "auto-fit-on-release").firstMatch.exists)
        XCTAssertFalse(app.navigationBars["Photos"].exists)
        capture(app, "48-SampleMirrorSetup")
        app.terminate()
        app.launchArguments = ["--uitesting"]
        app.launch()
        let project = app.buttons["Open Travel example, 4 photos"]
        XCTAssertTrue(project.waitForExistence(timeout: 10))
        project.tap()
        for index in 1...4 {
            XCTAssertTrue(app.staticTexts["\(index) of 4"].waitForExistence(timeout: 10))
            let accept = app.buttons["accept-photo-edit"]
            XCTAssertEqual(accept.label, index == 4 ? "Finish" : "Next")
            accept.tap()
        }
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["accept-photo-edit"].exists)
        XCTAssertFalse(app.navigationBars["Photos"].exists)
        app.buttons["Play"].tap()
        XCTAssertTrue(app.buttons["Pause"].waitForExistence(timeout: 5))
        app.buttons["Pause"].tap()
        capture(app, "49-TravelExample")
        app.buttons["open-photos"].tap()
        let gallery = app.collectionViews["photo-gallery"]
        XCTAssertTrue(gallery.waitForExistence(timeout: 5))
        XCTAssertEqual(gallery.cells.count, 4)
        gallery.cells.firstMatch.tap()
        XCTAssertTrue(app.buttons["accept-photo-edit"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.buttons["accept-photo-edit"].label, "Done")
        app.buttons["accept-photo-edit"].tap()
        XCTAssertTrue(gallery.waitForExistence(timeout: 5))
        returnToVideo(app)
        app.navigationBars.buttons["Projects"].tap()
        XCTAssertTrue(app.buttons["Open Travel example, 4 photos"].waitForExistence(timeout: 5))
        app.terminate()
        app.launchArguments = ["--uitesting"]
        app.launch()
        XCTAssertTrue(app.buttons["Open Travel example, 4 photos"].waitForExistence(timeout: 5))
        app.terminate()
    }

    func testDiscardingSampleSetupReturnsToWelcome() {
        let app = XCUIApplication()
        app.launchArguments = ["--uitesting", "--reset-test-library"]
        app.launch()
        XCTAssertTrue(app.buttons["try-sample-photos"].waitForExistence(timeout: 10))
        app.buttons["try-sample-photos"].tap()
        XCTAssertTrue(app.buttons["accept-photo-edit"].waitForExistence(timeout: 15))
        app.buttons["accept-photo-edit"].tap()
        XCTAssertTrue(app.staticTexts["2 of 4"].waitForExistence(timeout: 5))
        app.buttons["cancel-photo-edit"].tap()
        app.buttons["Discard Photos"].tap()
        XCTAssertTrue(app.buttons["try-sample-photos"].waitForExistence(timeout: 5))
        app.terminate()
        app.launchArguments = ["--uitesting"]
        app.launch()
        XCTAssertTrue(app.buttons["try-sample-photos"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["Open Travel example, 4 photos"].exists)
        app.terminate()
    }

    func testAutoFitRulerAlignmentAtLargestTextSize() {
        let app = XCUIApplication()
        app.launchArguments = [
            "--uitesting", "--reset-test-library",
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
        ]
        app.launch()
        let choose = app.buttons["Choose Photos"]
        XCTAssertTrue(choose.waitForExistence(timeout: 10))
        if !choose.isHittable { app.swipeUp() }
        choose.tap()
        XCTAssertNoThrow(try pickPhotos(app, count: 2))
        let toggle = app.descendants(matching: .any).matching(identifier: "auto-fit-on-release").firstMatch
        XCTAssertTrue(toggle.waitForExistence(timeout: 15))
        XCTAssertTrue(toggle.isHittable)
        let canvas = app.otherElements["photo-editor-canvas"]
        XCTAssertGreaterThan(canvas.frame.height, 100)
        XCTAssertEqual(toggle.frame.minX, app.frame.minX + 16, accuracy: 1)
        let tip = app.staticTexts["Outline the mirror"]
        XCTAssertTrue(tip.exists)
        XCTAssertGreaterThanOrEqual(tip.frame.minY, canvas.frame.maxY)
        XCTAssertLessThanOrEqual(tip.frame.maxY, toggle.frame.minY)
        XCTAssertLessThanOrEqual(toggle.frame.maxX, app.frame.maxX - 12)
        capture(app, "44-AutoFitGuidanceLargestText")
        app.terminate()
    }

    func testVisibleAutoFitTogglePersistsAndKeepsManualAdjustments() throws {
        let app = try createProject()
        app.buttons["edit-photo"].tap()
        let toggle = app.descendants(matching: .any).matching(identifier: "auto-fit-on-release").firstMatch
        XCTAssertTrue(toggle.waitForExistence(timeout: 5))
        XCTAssertTrue(toggle.isHittable)
        XCTAssertEqual(toggle.value as? String, "On")
        let canvas = app.otherElements["photo-editor-canvas"]
        XCTAssertGreaterThanOrEqual(toggle.frame.minY, canvas.frame.maxY)
        XCTAssertLessThan(toggle.frame.minY - canvas.frame.maxY, 24)
        XCTAssertEqual(toggle.frame.minX, app.frame.minX + 16, accuracy: 1)
        capture(app, "42-AutoFitOn")
        toggle.tap()
        XCTAssertEqual(toggle.value as? String, "Off")
        let outline = app.otherElements["Mirror outline"]
        XCTAssertTrue(outline.waitForExistence(timeout: 5))
        let outlineValue = outline.value as? String
        outline.doubleTap()
        XCTAssertEqual(outline.value as? String, outlineValue, "Zooming preserves the source outline")
        capture(app, "45-ZoomedMirrorControls")
        let originalX = outline.frame.midX
        outline.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.5)).press(
            forDuration: 0.1,
            thenDragTo: outline.coordinate(withNormalizedOffset: .init(dx: 0.6, dy: 0.5)))
        XCTAssertGreaterThan(abs(outline.frame.midX - originalX), 1)
        XCTAssertTrue((outline.value as? String)?.hasPrefix("Manual outline") == true)
        XCTAssertFalse(app.descendants(matching: .any).matching(identifier: "refinement-progress").firstMatch.exists)
        capture(app, "43-AutoFitOff")
        app.buttons["cancel-photo-edit"].tap()
        app.buttons["edit-photo"].tap()
        XCTAssertTrue(toggle.waitForExistence(timeout: 5))
        XCTAssertEqual(toggle.value as? String, "Off")
        app.terminate()
        app.launchArguments = ["--uitesting"]
        app.launch()
        let project = app.buttons["Open Project 1, 2 photos"]
        XCTAssertTrue(project.waitForExistence(timeout: 10))
        project.staticTexts["Project 1"].tap()
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 5))
        app.buttons["edit-photo"].tap()
        XCTAssertTrue(toggle.waitForExistence(timeout: 5))
        XCTAssertEqual(toggle.value as? String, "Off")
        toggle.tap()
        XCTAssertEqual(toggle.value as? String, "On")
        XCTAssertTrue(
            app.descendants(matching: .any).matching(identifier: "refinement-progress").firstMatch.waitForExistence(
                timeout: 5))
        app.terminate()
    }

    func testProjectVideoPhotosAndCrop() throws {
        let app = try createProject()
        capture(app, "02-Video")
        app.buttons["Project options"].tap()
        XCTAssertTrue(app.buttons["Rename"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Add Photos…"].exists)
        XCTAssertTrue(app.buttons["edit-current-photo"].exists)
        capture(app, "18-ProjectOptions")
        app.coordinate(withNormalizedOffset: .init(dx: 0.1, dy: 0.5)).tap()
        openAspectRatio(app)
        capture(app, "30-VideoLayout")
        app.buttons["4:5"].tap()
        openVideoOptions(app)
        capture(app, "31-VideoOptions")
        app.buttons["photo-timing-menu"].tap()
        app.buttons["1 s"].tap()
        let time = app.staticTexts["video-time"]
        XCTAssertTrue((time.value as? String)?.hasSuffix(" of 2.0 seconds") == true)
        assertCenteredVideoTime(app)
        openVideoOptions(app)
        app.buttons["Center Mirrors"].tap()
        openVideoOptions(app)
        app.buttons["Fill Frame"].tap()
        let timeline = app.otherElements["video-timeline"]
        XCTAssertTrue(timeline.waitForExistence(timeout: 5))
        timeline.coordinate(withNormalizedOffset: .init(dx: 0.2, dy: 0.5)).press(
            forDuration: 0.1, thenDragTo: timeline.coordinate(withNormalizedOffset: .init(dx: 0.8, dy: 0.5)))
        app.buttons["edit-photo"].tap()
        XCTAssertTrue(app.buttons["tool-crop"].waitForExistence(timeout: 5))
        capture(app, "03-Mirror")
        app.buttons["tool-crop"].tap()
        XCTAssertTrue(app.otherElements["crop-canvas"].waitForExistence(timeout: 5))
        app.buttons["Rotate photo left"].tap()
        app.buttons["Flip photo"].tap()
        let straighten = app.staticTexts["straighten-value"]
        let initialAngle = straighten.label
        let ruler = app.otherElements["adjustment-ruler"]
        ruler.coordinate(withNormalizedOffset: .init(dx: 0.65, dy: 0.5)).press(
            forDuration: 0.1,
            thenDragTo: ruler.coordinate(withNormalizedOffset: .init(dx: 0.3, dy: 0.5)))
        XCTAssertNotEqual(straighten.label, initialAngle)
        capture(app, "04-Crop")
        app.buttons["cancel-photo-edit"].tap()
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 5))
        app.buttons["open-photos"].tap()
        XCTAssertTrue(app.collectionViews["photo-gallery"].waitForExistence(timeout: 5))
        capture(app, "05-Photos")
        let cells = app.collectionViews["photo-gallery"].cells
        XCTAssertEqual(cells.count, 2)
        cells.element(boundBy: 0).tap()
        XCTAssertTrue(app.buttons["accept-photo-edit"].waitForExistence(timeout: 5))
        app.buttons["Photo options"].tap()
        app.buttons["Exclude from Video"].tap()
        app.buttons["accept-photo-edit"].tap()
        XCTAssertTrue(app.collectionViews["photo-gallery"].waitForExistence(timeout: 5))
        returnToVideo(app)
        app.buttons["Share"].tap()
        XCTAssertTrue(app.buttons["Share Video…"].waitForExistence(timeout: 5))
        capture(app, "06-Share")
        app.buttons["Share Video…"].tap()
        XCTAssertTrue(app.buttons["header.closeButton"].waitForExistence(timeout: 30))
        capture(app, "07-SystemShare")
        app.buttons["header.closeButton"].tap()
        app.buttons["Done"].tap()
        app.terminate()
    }

    func testCancelledImportAndProjectPersistence() throws {
        let app = try createProject()
        app.buttons["Project options"].tap()
        app.buttons["Add Photos…"].tap()
        try pickPhotos(app, count: 1)
        XCTAssertTrue(app.buttons["cancel-photo-edit"].waitForExistence(timeout: 15))
        app.buttons["cancel-photo-edit"].tap()
        XCTAssertTrue(app.staticTexts["Discard 1 new photo?"].waitForExistence(timeout: 5))
        app.buttons["Discard Photo"].tap()
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 5))
        app.buttons["Project options"].tap()
        app.buttons["Rename"].tap()
        let name = app.textFields["Project name"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.tap()
        let currentName = try XCTUnwrap(name.value as? String)
        name.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: currentName.count) + "Summer")
        app.alerts.buttons["Save"].tap()
        app.navigationBars.buttons["Projects"].tap()
        XCTAssertTrue(app.scrollViews["projects-gallery"].waitForExistence(timeout: 5))
        capture(app, "08-Projects")
        app.terminate()
        app.launchArguments = ["--uitesting"]
        app.launch()
        XCTAssertTrue(app.buttons["Open Summer, 2 photos"].waitForExistence(timeout: 8))
        app.buttons["Open Summer, 2 photos"].tap()
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 5))
    }

    func testDiscardConfirmationCountsTheWholeNewSelection() throws {
        let app = try createProject()
        app.buttons["Project options"].tap()
        app.buttons["Add Photos…"].tap()
        try pickPhotos(app, count: 2)
        XCTAssertTrue(app.buttons["accept-photo-edit"].waitForExistence(timeout: 15))
        app.buttons["accept-photo-edit"].tap()
        XCTAssertTrue(app.staticTexts["2 of 2"].waitForExistence(timeout: 5))
        app.buttons["cancel-photo-edit"].tap()
        XCTAssertTrue(app.staticTexts["Discard 2 new photos?"].waitForExistence(timeout: 5))
        capture(app, "42-DiscardNewPhotos")
        app.buttons["Keep Editing"].tap()
        XCTAssertTrue(app.staticTexts["2 of 2"].waitForExistence(timeout: 5))
        app.buttons["cancel-photo-edit"].tap()
        app.buttons["Discard Photos"].tap()
        XCTAssertTrue(app.buttons["open-photos"].waitForExistence(timeout: 5))
        app.buttons["open-photos"].tap()
        let gallery = app.collectionViews["photo-gallery"]
        XCTAssertTrue(gallery.waitForExistence(timeout: 5))
        XCTAssertEqual(gallery.cells.count, 2)
        app.terminate()
    }

    func testExcludedPhotosCanReturnToVideo() throws {
        let app = try createProject()
        for _ in 0..<2 {
            app.buttons["Project options"].tap()
            app.buttons["Exclude from Video"].tap()
        }
        XCTAssertTrue(app.staticTexts["No photos included"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["View Photos"].isHittable)
        capture(app, "43-NoPhotosIncluded")
        app.buttons["View Photos"].tap()
        let gallery = app.collectionViews["photo-gallery"]
        XCTAssertTrue(gallery.waitForExistence(timeout: 5))
        gallery.cells.element(boundBy: 0).press(forDuration: 1)
        app.buttons["Include in Video"].tap()
        returnToVideo(app)
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 5))
        app.terminate()
    }

    func testLargeTextLayout() throws {
        let app = try createProject(extra: [
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
        ])
        XCTAssertTrue(app.buttons["open-photos"].isHittable)
        XCTAssertLessThan(app.buttons["open-photos"].frame.height, 60)
        assertCenteredVideoTime(app)
        openVideoOptions(app)
        XCTAssertTrue(app.buttons["Center Mirrors"].waitForExistence(timeout: 5))
        if !app.buttons["Fill Frame"].isHittable { app.buttons["aspect-ratio-menu"].swipeUp() }
        XCTAssertTrue(app.buttons["Fill Frame"].isHittable)
        app.buttons["Fill Frame"].tap()
        capture(app, "09-LargeTextVideo")
        app.navigationBars.buttons["Projects"].coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(app.buttons["open-settings"].waitForExistence(timeout: 8))
        app.buttons["open-settings"].tap()
        XCTAssertTrue(app.buttons["replay-tips"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.navigationBars["Settings"].buttons.firstMatch.isHittable)
        capture(app, "24-LargeTextSettings")
        app.buttons["replay-tips"].tap()
        let confirmation = app.descendants(matching: .any).matching(identifier: "tips-replay-confirmation").firstMatch
        XCTAssertTrue(confirmation.waitForExistence(timeout: 2))
        XCTAssertTrue(app.navigationBars["Settings"].buttons.firstMatch.isHittable)
        XCTAssertLessThan(confirmation.frame.height, app.frame.height * 0.25)
        capture(app, "27-LargeTextConfirmation")
        app.navigationBars["Settings"].buttons.firstMatch.tap()
        app.buttons["Open Project 1, 2 photos"].tap()
        app.buttons["Share"].tap()
        XCTAssertTrue(app.buttons["Save Aligned Photos"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Save Aligned Photos"].isHittable)
        capture(app, "34-LargeTextShare")
        app.buttons["Done"].tap()
        app.buttons["edit-photo"].tap()
        XCTAssertTrue(app.buttons["tool-crop"].waitForExistence(timeout: 5))
        capture(app, "10-LargeTextEditor")
    }

    func testWelcomeAtLargestTextSize() {
        let app = XCUIApplication()
        app.launchArguments = [
            "--uitesting", "--reset-test-library",
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
        ]
        app.launch()
        let heading = app.staticTexts["welcome-heading"]
        XCTAssertTrue(heading.waitForExistence(timeout: 10))
        XCTAssertEqual(heading.label, "Mirror photos.\nOne video.")
        let description = app.staticTexts["welcome-description"]
        XCTAssertTrue(description.exists)
        XCTAssertGreaterThan(description.frame.minY, heading.frame.maxY)
        capture(app, "40-LargeTextWelcome")
        let choosePhotos = app.buttons["Choose Photos"]
        if !choosePhotos.isHittable { app.swipeUp() }
        XCTAssertTrue(choosePhotos.isHittable)
        XCTAssertGreaterThanOrEqual(choosePhotos.frame.minY, description.frame.maxY)
        let samplePhotos = app.buttons["try-sample-photos"]
        if !samplePhotos.isHittable { app.swipeUp() }
        XCTAssertTrue(samplePhotos.isHittable)
        XCTAssertGreaterThanOrEqual(samplePhotos.frame.minY, choosePhotos.frame.maxY)
        capture(app, "41-LargeTextWelcomeAction")
        app.terminate()
    }

    func testGalleryDragCropAndExclusionRecovery() throws {
        let app = try createProject()
        app.buttons["open-photos"].tap()
        let gallery = app.collectionViews["photo-gallery"]
        XCTAssertTrue(gallery.waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Change the order"].waitForExistence(timeout: 5))
        let cells = gallery.cells
        cells.element(boundBy: 0).coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.5))
            .press(
                forDuration: 0.5,
                thenDragTo: cells.element(boundBy: 1).coordinate(withNormalizedOffset: .init(dx: 0.85, dy: 0.5)),
                withVelocity: .slow, thenHoldForDuration: 0.5)
        let reordered = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "label BEGINSWITH %@", "Photo 2,"), object: cells.element(boundBy: 0))
        XCTAssertEqual(XCTWaiter.wait(for: [reordered], timeout: 5), .completed)
        XCTAssertTrue(app.staticTexts["Change the order"].waitForNonExistence(timeout: 5))
        capture(app, "11-ReorderedPhotos")
        cells.element(boundBy: 0).tap()
        app.buttons["tool-crop"].tap()
        let crop = app.otherElements["crop-canvas"]
        XCTAssertTrue(crop.waitForExistence(timeout: 5))
        let before = crop.value as? String
        crop.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.01)).press(
            forDuration: 0.1,
            thenDragTo: crop.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.16)))
        XCTAssertNotEqual(crop.value as? String, before)
        capture(app, "12-AdjustedCrop")
        app.buttons["accept-photo-edit"].tap()
        XCTAssertTrue(gallery.waitForExistence(timeout: 5))
        for index in 0..<2 {
            cells.element(boundBy: index).press(forDuration: 1.0)
            app.buttons["Exclude from Video"].tap()
        }
        returnToVideo(app)
        XCTAssertTrue(app.staticTexts["No photos included"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Share"].isEnabled)
        capture(app, "13-ExcludedVideo")
        app.buttons["open-photos"].tap()
        cells.element(boundBy: 0).press(forDuration: 1.0)
        app.buttons["Include in Video"].tap()
        returnToVideo(app)
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 5))
        app.buttons["open-photos"].tap()
        cells.element(boundBy: 1).press(forDuration: 1)
        app.buttons["Remove Photo"].tap()
        XCTAssertTrue(app.staticTexts["Remove “Photo 1” from this project?"].waitForExistence(timeout: 5))
        capture(app, "33-RemovePhoto")
        app.buttons["Remove Photo"].tap()
        XCTAssertEqual(cells.count, 1)
        XCTAssertTrue(app.staticTexts["Photo removed"].waitForExistence(timeout: 5))
        capture(app, "35-PhotoRemoved")
        XCTAssertTrue(app.staticTexts["Photo removed"].waitForNonExistence(timeout: 5))
        app.terminate()
    }

    func testInterruptedSetupResumesAtNextPhoto() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--uitesting", "--reset-test-library"]
        app.launch()
        XCTAssertTrue(app.buttons["Choose Photos"].waitForExistence(timeout: 10))
        app.buttons["Choose Photos"].tap()
        try pickPhotos(app, count: 2)
        XCTAssertTrue(app.buttons["accept-photo-edit"].waitForExistence(timeout: 15))
        app.buttons["accept-photo-edit"].tap()
        XCTAssertTrue(app.staticTexts["2 of 2"].waitForExistence(timeout: 5))
        app.terminate()
        app.launchArguments = ["--uitesting"]
        app.launch()
        let project = app.buttons["Open Project 1, 2 photos"]
        XCTAssertTrue(project.waitForExistence(timeout: 8))
        project.tap()
        XCTAssertTrue(app.staticTexts["2 of 2"].waitForExistence(timeout: 5))
        app.buttons["accept-photo-edit"].tap()
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 5))
        app.buttons["open-photos"].tap()
        XCTAssertEqual(app.collectionViews["photo-gallery"].cells.count, 2)
        app.terminate()
    }

    func testCancellingNewProjectPickerStaysCancelled() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--uitesting", "--reset-test-library"]
        app.launch()
        XCTAssertTrue(app.buttons["Choose Photos"].waitForExistence(timeout: 10))
        app.buttons["Choose Photos"].tap()
        let picker = app.navigationBars["Photos"]
        XCTAssertTrue(picker.waitForExistence(timeout: 10))
        picker.buttons["Cancel"].tap()
        XCTAssertTrue(app.staticTexts["welcome-heading"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Open Project 1, 0 photos"].exists)
        XCTAssertFalse(picker.exists)
        app.terminate()
        app.launchArguments = ["--uitesting"]
        app.launch()
        XCTAssertTrue(app.staticTexts["welcome-heading"].waitForExistence(timeout: 5))
        app.terminate()
    }

    func testDiscardingInitialSetupCancelsOnlyTheNewProject() throws {
        let app = try createProject()
        app.navigationBars.buttons["Projects"].tap()
        app.buttons["New Project"].tap()
        try pickPhotos(app, count: 2)
        XCTAssertTrue(app.buttons["accept-photo-edit"].waitForExistence(timeout: 15))
        app.buttons["accept-photo-edit"].tap()
        XCTAssertTrue(app.staticTexts["2 of 2"].waitForExistence(timeout: 5))
        app.buttons["cancel-photo-edit"].tap()
        app.buttons["Discard Photos"].tap()
        XCTAssertTrue(app.buttons["Open Project 1, 2 photos"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Open Project 2, 0 photos"].exists)
        app.terminate()
        app.launchArguments = ["--uitesting"]
        app.launch()
        XCTAssertTrue(app.buttons["Open Project 1, 2 photos"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Open Project 2, 0 photos"].exists)
        app.terminate()
    }

    func testRemovingAllPhotosKeepsTheProjectWhenThePickerIsCancelled() throws {
        let app = try createProject()
        for _ in 0..<2 {
            app.buttons["Project options"].tap()
            confirmPhotoRemoval(app)
        }
        XCTAssertTrue(app.staticTexts["Add mirror photos"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Choose Photos"].isHittable)
        capture(app, "46-EmptyProject")
        app.buttons["Choose Photos"].tap()
        let picker = app.navigationBars["Photos"]
        XCTAssertTrue(picker.waitForExistence(timeout: 10))
        picker.buttons["Cancel"].tap()
        XCTAssertTrue(app.staticTexts["Add mirror photos"].waitForExistence(timeout: 5))
        app.navigationBars.buttons["Projects"].tap()
        XCTAssertTrue(app.buttons["Open Project 1, 0 photos"].waitForExistence(timeout: 5))
        app.terminate()
    }

    func testSetupFeedbackAndTimelineScrubStayInProject() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--uitesting", "--reset-test-library"]
        app.launch()
        XCTAssertTrue(app.buttons["Choose Photos"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.navigationBars["Projects"].exists)
        capture(app, "14-CleanWelcome")
        app.buttons["Choose Photos"].tap()
        try pickPhotos(app, count: 2)
        for index in 1...2 {
            XCTAssertTrue(app.staticTexts["\(index) of 2"].waitForExistence(timeout: 15))
            let outline = app.otherElements["Mirror outline"]
            XCTAssertTrue(outline.waitForExistence(timeout: 5))
            outline.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.5)).press(
                forDuration: 0.1,
                thenDragTo: outline.coordinate(withNormalizedOffset: .init(dx: 0.25, dy: 0.25)))
            let outcome = XCTNSPredicateExpectation(
                predicate: NSPredicate { _, _ in
                    ["refinement-progress", "refinement-success", "refinement-warning"].contains { id in
                        app.descendants(matching: .any).matching(identifier: id).firstMatch.exists
                    } || (outline.value as? String)?.hasPrefix("Automatically fitted outline") == true
                }, object: nil)
            let result = XCTWaiter.wait(for: [outcome], timeout: 8)
            if result != .completed {
                capture(app, "17-MissingFeedback")
                let description = XCTAttachment(string: app.debugDescription)
                description.name = "Refinement hierarchy"
                description.lifetime = .keepAlways
                add(description)
            }
            XCTAssertEqual(result, .completed)
            capture(app, "15-SetupPhoto\(index)")
            app.buttons["accept-photo-edit"].tap()
        }
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 8))
        let timeline = app.otherElements["video-timeline"]
        timeline.coordinate(withNormalizedOffset: .init(dx: 0.01, dy: 0.06)).press(
            forDuration: 0.1,
            thenDragTo: timeline.coordinate(withNormalizedOffset: .init(dx: 0.9, dy: 0.06)))
        XCTAssertTrue(app.buttons["edit-photo"].isHittable)
        openAspectRatio(app)
        app.buttons["4:5"].tap()
        let viewport = try visibleViewport(app).frame
        XCTAssertEqual(viewport.width / viewport.height, 4.0 / 5.0, accuracy: 0.01)
        let pausedFrame = app.otherElements["video-preview"].frame
        app.buttons["Play"].tap()
        XCTAssertTrue(app.buttons["Pause"].waitForExistence(timeout: 5))
        let playingFrame = app.otherElements["video-preview"].frame
        XCTAssertEqual(pausedFrame.width, playingFrame.width, accuracy: 1)
        XCTAssertEqual(pausedFrame.height, playingFrame.height, accuracy: 1)
        XCTAssertEqual(pausedFrame.minY, playingFrame.minY, accuracy: 1)
        app.buttons["Pause"].tap()
        capture(app, "16-AlignedTimeline")
        app.terminate()
    }

    func testSettingsReplayTipsAndSupport() throws {
        let app = try createProject()
        app.navigationBars.buttons["Projects"].tap()
        XCTAssertTrue(app.buttons["open-settings"].waitForExistence(timeout: 10))
        app.buttons["open-settings"].tap()
        XCTAssertTrue(app.buttons["replay-tips"].waitForExistence(timeout: 5))
        capture(app, "19-Settings")
        app.buttons["Send Feedback"].tap()
        XCTAssertTrue(app.buttons["Copy Email Address"].waitForExistence(timeout: 5))
        app.buttons["Copy Email Address"].tap()
        XCTAssertTrue(app.buttons["Email Address Copied"].exists)
        capture(app, "20-Contact")
        app.buttons["close-contact"].tap()
        app.navigationBars["Settings"].buttons.firstMatch.tap()
        app.buttons["Open Project 1, 2 photos"].tap()
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 8))
        app.buttons["edit-photo"].tap()
        XCTAssertFalse(app.staticTexts["Outline the mirror"].exists)
        app.buttons["cancel-photo-edit"].tap()
        let guide = try XCTUnwrap(
            app.otherElements.matching(identifier: "Mirror position").allElementsBoundByIndex.first { $0.isHittable })
        guide.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.5)).press(
            forDuration: 0.1,
            thenDragTo: guide.coordinate(withNormalizedOffset: .init(dx: 0.65, dy: 0.5)))
        XCTAssertTrue(app.staticTexts["Align every mirror"].waitForNonExistence(timeout: 5))
        app.navigationBars.buttons["Projects"].tap()
        app.buttons["open-settings"].tap()
        let helpRow = app.buttons["Get Help"].frame
        app.buttons["replay-tips"].tap()
        let confirmation = app.descendants(matching: .any).matching(identifier: "tips-replay-confirmation").firstMatch
        XCTAssertTrue(confirmation.waitForExistence(timeout: 2))
        XCTAssertEqual(helpRow.minY, app.buttons["Get Help"].frame.minY, accuracy: 1)
        capture(app, "25-TipsConfirmation")
        XCTAssertTrue(confirmation.waitForNonExistence(timeout: 5))
        app.coordinate(withNormalizedOffset: .init(dx: 0.005, dy: 0.5)).press(
            forDuration: 0.1,
            thenDragTo: app.coordinate(withNormalizedOffset: .init(dx: 0.85, dy: 0.5)))
        XCTAssertTrue(app.scrollViews["projects-gallery"].waitForExistence(timeout: 5))
        app.buttons["Open Project 1, 2 photos"].tap()
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 5))
        let alignmentTip = app.staticTexts["Align every mirror"]
        XCTAssertTrue(alignmentTip.waitForExistence(timeout: 5))
        let image = try visibleViewport(app).frame
        let timeline = app.otherElements["video-timeline"].frame
        XCTAssertGreaterThan(alignmentTip.frame.minY, image.maxY)
        XCTAssertLessThan(alignmentTip.frame.maxY, timeline.minY)
        capture(app, "26-AlignmentTipPlacement")
        app.buttons["edit-photo"].tap()
        XCTAssertTrue(app.staticTexts["Outline the mirror"].waitForExistence(timeout: 5))
        capture(app, "22-ReplayedTip")
        app.buttons["cancel-photo-edit"].tap()
        app.terminate()
    }

    func testVideoAndAlignedPhotosSaveToLibrary() throws {
        let app = try createProject()
        app.buttons["Share"].tap()
        XCTAssertTrue(app.buttons["Save Video"].waitForExistence(timeout: 5))
        let actions = app.descendants(matching: .any).matching(identifier: "export-actions").firstMatch
        let originalFrame = actions.frame
        app.buttons["Save Video"].tap()
        XCTAssertTrue(app.staticTexts["Saved to Photos"].waitForExistence(timeout: 30))
        XCTAssertEqual(actions.frame.minY, originalFrame.minY, accuracy: 1)
        XCTAssertEqual(actions.frame.height, originalFrame.height, accuracy: 1)
        XCTAssertTrue(app.staticTexts["Saved to Photos"].waitForNonExistence(timeout: 5))
        app.buttons["Save Aligned Photos"].tap()
        XCTAssertTrue(app.staticTexts["Saved to Photos"].waitForExistence(timeout: 30))
        XCTAssertEqual(actions.frame.minY, originalFrame.minY, accuracy: 1)
        let confirmation = app.descendants(matching: .any).matching(identifier: "export-confirmation").firstMatch
        XCTAssertGreaterThan(confirmation.frame.minY, app.buttons["Save Aligned Photos"].frame.midY)
        capture(app, "23-PhotosSaved")
        XCTAssertTrue(app.staticTexts["Saved to Photos"].waitForNonExistence(timeout: 5))
        app.buttons["Done"].tap()
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 5))
        app.terminate()
    }

    func testNamedProjectDeletionReturnsToWelcome() throws {
        let app = try createProject()
        app.navigationBars.buttons["Projects"].tap()
        let project = app.buttons["Open Project 1, 2 photos"]
        XCTAssertTrue(project.waitForExistence(timeout: 5))
        project.press(forDuration: 1)
        app.buttons["Delete Project"].tap()
        XCTAssertTrue(app.staticTexts["Delete “Project 1”?"].waitForExistence(timeout: 5))
        capture(app, "32-DeleteProject")
        app.buttons["Delete Project"].tap()
        XCTAssertTrue(app.buttons["Choose Photos"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["open-settings"].exists)
        XCTAssertTrue(app.staticTexts["Project deleted"].waitForExistence(timeout: 5))
        capture(app, "36-ProjectDeleted")
        XCTAssertTrue(app.staticTexts["Project deleted"].waitForNonExistence(timeout: 5))
    }

    func testRemovalFeedbackFromVideoAndPhotoEditors() throws {
        let app = try createProject()
        app.buttons["edit-photo"].tap()
        XCTAssertTrue(app.buttons["Photo options"].waitForExistence(timeout: 5))
        app.buttons["Photo options"].tap()
        confirmPhotoRemoval(app)
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Photo removed"].waitForExistence(timeout: 5))
        capture(app, "37-EditorPhotoRemoved")
        XCTAssertTrue(app.staticTexts["Photo removed"].waitForNonExistence(timeout: 5))

        app.buttons["Project options"].tap()
        app.buttons["Add Photos…"].tap()
        try pickPhotos(app, count: 2)
        XCTAssertTrue(app.buttons["Photo options"].waitForExistence(timeout: 15))
        app.buttons["Photo options"].tap()
        confirmPhotoRemoval(app)
        XCTAssertTrue(app.staticTexts["1 of 1"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Photo removed"].waitForExistence(timeout: 5))
        capture(app, "38-SetupPhotoRemoved")
        app.buttons["accept-photo-edit"].tap()
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 5))

        app.buttons["Project options"].tap()
        confirmPhotoRemoval(app)
        XCTAssertTrue(app.staticTexts["Photo removed"].waitForExistence(timeout: 5))
    }

    func testPhotosBackAndAddingReturnsToTheSameProject() throws {
        let app = try createProject()
        XCTAssertTrue(app.buttons["open-photos"].isHittable)
        capture(app, "28-ProjectWithoutTabs")
        app.buttons["open-photos"].tap()
        let gallery = app.collectionViews["photo-gallery"]
        XCTAssertTrue(gallery.waitForExistence(timeout: 5))
        XCTAssertNotEqual(app.navigationBars["Photos"].buttons.firstMatch.label, "Projects")
        capture(app, "29-PhotosNavigation")
        XCUIDevice.shared.press(.home)
        app.activate()
        XCTAssertTrue(gallery.waitForExistence(timeout: 5))
        XCTAssertEqual(gallery.cells.count, 2)
        app.coordinate(withNormalizedOffset: .init(dx: 0.001, dy: 0.5)).press(
            forDuration: 0.1,
            thenDragTo: app.coordinate(withNormalizedOffset: .init(dx: 0.85, dy: 0.5)))
        XCTAssertTrue(app.buttons["open-photos"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["edit-photo"].isHittable)
        XCTAssertFalse(app.scrollViews["projects-gallery"].exists)
        app.buttons["open-photos"].tap()
        app.buttons["Add Photos"].tap()
        try pickPhotos(app, count: 1)
        XCTAssertTrue(app.buttons["accept-photo-edit"].waitForExistence(timeout: 15))
        app.buttons["accept-photo-edit"].tap()
        XCTAssertTrue(gallery.waitForExistence(timeout: 8))
        XCTAssertEqual(gallery.cells.count, 3)
        gallery.cells.firstMatch.tap()
        XCTAssertTrue(app.buttons["cancel-photo-edit"].waitForExistence(timeout: 5))
        app.buttons["cancel-photo-edit"].tap()
        XCTAssertTrue(gallery.waitForExistence(timeout: 5))
        returnToVideo(app)
        XCTAssertTrue(app.buttons["edit-photo"].isHittable)
        XCTAssertFalse(app.scrollViews["projects-gallery"].exists)
        app.terminate()
    }

    private func openVideoOptions(_ app: XCUIApplication) {
        app.buttons["video-options"].tap()
        XCTAssertTrue(app.buttons["aspect-ratio-menu"].waitForExistence(timeout: 5))
    }

    private func openAspectRatio(_ app: XCUIApplication) {
        openVideoOptions(app)
        app.buttons["aspect-ratio-menu"].tap()
        XCTAssertTrue(app.buttons["9:16"].waitForExistence(timeout: 5))
    }

    private func assertCenteredVideoTime(_ app: XCUIApplication) {
        let time = app.staticTexts["video-time"].frame
        XCTAssertEqual(time.midX, app.frame.midX, accuracy: 1)
        XCTAssertFalse(time.intersects(app.buttons["video-options"].frame))
        XCTAssertFalse(time.intersects(app.buttons["open-photos"].frame))
    }

    private func returnToVideo(_ app: XCUIApplication) {
        app.navigationBars["Photos"].buttons.firstMatch.tap()
        XCTAssertTrue(app.buttons["open-photos"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["open-photos"].isHittable)
    }

    private func visibleViewport(_ app: XCUIApplication) throws -> XCUIElement {
        try XCTUnwrap(
            app.descendants(matching: .any).matching(identifier: "photo-preview-image").allElementsBoundByIndex.first {
                !$0.frame.isEmpty && $0.frame.intersects(app.frame)
            })
    }

    private func createProject(extra: [String] = []) throws -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["--uitesting", "--reset-test-library"] + extra
        app.launch()
        XCTAssertTrue(app.buttons["Choose Photos"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["open-settings"].exists)
        capture(app, "01-Welcome")
        if !app.buttons["Choose Photos"].isHittable { app.swipeUp() }
        app.buttons["Choose Photos"].tap()
        try pickPhotos(app, count: 2)
        for _ in 0..<2 {
            XCTAssertTrue(app.buttons["accept-photo-edit"].waitForExistence(timeout: 15))
            app.buttons["accept-photo-edit"].tap()
        }
        XCTAssertTrue(app.buttons["edit-photo"].waitForExistence(timeout: 8))
        return app
    }

    private func confirmPhotoRemoval(_ app: XCUIApplication) {
        app.buttons["Remove Photo"].tap()
        let title = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Remove “")).firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        app.buttons["Remove Photo"].tap()
    }

    private func pickPhotos(_ app: XCUIApplication, count: Int) throws {
        let picker = app.navigationBars.matching(identifier: "Photos").firstMatch
        XCTAssertTrue(picker.waitForExistence(timeout: 10))
        let intro = app.buttons["Close"].firstMatch
        if intro.exists && intro.isHittable { intro.tap() }
        let photos = app.images.matching(identifier: "PXGGridLayout-Info")
        XCTAssertTrue(photos.firstMatch.waitForExistence(timeout: 10))
        for index in 0..<count {
            photos.element(boundBy: index).coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.5)).tap()
        }
        let done = app.navigationBars.buttons.matching(
            NSPredicate(format: "label == %@ OR label == %@", "Done", "Add")
        ).firstMatch
        XCTAssertTrue(done.waitForExistence(timeout: 5))
        let enabled = XCTNSPredicateExpectation(predicate: NSPredicate(format: "enabled == true"), object: done)
        XCTAssertEqual(XCTWaiter.wait(for: [enabled], timeout: 5), .completed)
        done.tap()
    }

    private func capture(_ app: XCUIApplication, _ name: String) {
        guard ProcessInfo.processInfo.environment["SELFIEMIRROR_CAPTURE_SCREENSHOTS"] == "1" else { return }
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
