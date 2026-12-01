import XCTest
extension PhotoVeilUITests {
 @MainActor func testClubReferenceCapture() {
  let app = XCUIApplication()
  func load(_ fixture: String, _ mode: String) {
   app.terminate()
   app.launchArguments = ["-veil-ui-testing", "-veil-fixture", fixture, "-veil-mode", mode, "-veil-test-storage-id", UUID().uuidString, "-veil-synthetic-watermark-evidence", "-AppleInterfaceStyle", "Dark"]
   app.launch(); waitForRender(app, timeout: 120)
  }
  func capture(_ name: String) {
   let shot = app.screenshot()
   let doc = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
   try! shot.pngRepresentation.write(to: doc.appendingPathComponent(name + ".png"))
   let a = XCTAttachment(screenshot: shot); a.name=name; a.lifetime = .keepAlways; add(a)
   let canvas = app.descendants(matching: .any).matching(identifier: "photoRegions").firstMatch
   print("CLUBPHOTOFRAME \(name) \(canvas.frame)")
  }
  load("release-owned-sample", "faces")
  XCTAssertTrue(app.buttons["face_0"].waitForExistence(timeout: 20)); capture("club-01-face")
  app.buttons["pillar_watermark"].tap(); app.buttons["watermarkAdd"].tap(); waitForRender(app)
  app.buttons["watermarkText"].tap()
  app.buttons["watermarkClearText"].tap()
  let field = app.textFields["watermarkTextField"].exists ? app.textFields["watermarkTextField"] : app.textViews["watermarkTextField"]
  field.tap(); field.typeText("Confidential")
  app.buttons["watermarkApplyText"].tap(); waitForRender(app); capture("club-03-watermark")
  app.buttons["pillar_metadata"].tap(); app.buttons["metadataRemove"].tap(); waitForRender(app)
  app.buttons["finalPreview"].tap(); waitForRender(app); capture("club-05-review")
  XCTAssertTrue(app.buttons["saveMenu"].isHittable); XCTAssertTrue(app.buttons["export"].isHittable)
  app.buttons["saveMenu"].tap(); app.buttons["saveToVeil"].tap()
  XCTAssertTrue(app.buttons["dismissSaveNotice"].waitForExistence(timeout: 20))
  app.buttons["dismissSaveNotice"].tap()
  load("marketing-coast", "manual")
  app.buttons["pillar_metadata"].tap(); app.buttons["metadataRemove"].tap(); waitForRender(app); capture("club-04-metadata")
  load("two-people-car", "plate")
  XCTAssertTrue(app.buttons["plate_0"].waitForExistence(timeout: 20))
  app.buttons["effectMenu"].tap(); app.buttons["Redact"].tap(); waitForRender(app); capture("club-02-plate")
 }
}
