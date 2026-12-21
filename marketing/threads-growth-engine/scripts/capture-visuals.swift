import XCTest
extension PhotoVeilUITests {
 @MainActor func testVisualBatch() {
  let app = XCUIApplication()
  let scenes:[(String,String,String)] = [("driver","release-owned-sample","faces"),("cafe","marketing-cafe","faces"),("plate","two-people-car","plate"),("coast","marketing-coast","manual"),("document","marketing-card","manual"),("night","marketing-night","faces")]
  func capture(_ name:String) {
   let data=app.screenshot().pngRepresentation
   let dir=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
   try! data.write(to:dir.appendingPathComponent(name+".png"))
   let canvas=app.descendants(matching:.any).matching(identifier:"photoRegions").firstMatch
   print("VISUAL_CAPTURE \(name) \(Date().timeIntervalSince1970) \(canvas.frame)")
  }
  for (scene,fixture,mode) in scenes {
   print("VISUAL_START \(scene) \(Date().timeIntervalSince1970)")
   app.terminate()
   app.launchArguments=["-veil-ui-testing","-veil-fixture",fixture,"-veil-mode",mode,"-veil-test-storage-id",UUID().uuidString,"-veil-legacy-usage","0","-veil-synthetic-watermark-evidence","-AppleInterfaceStyle","Dark"]
   app.launch();waitForRender(app,timeout:120)
   if mode == "manual" {
    let canvas=app.scrollViews["photoCanvas"]
    let from=canvas.coordinate(withNormalizedOffset:CGVector(dx:0.22,dy:0.42))
    from.press(forDuration:0.1,thenDragTo:canvas.coordinate(withNormalizedOffset:CGVector(dx:0.72,dy:0.55)))
    waitForRender(app)
   }
   capture(scene+"-blur")
   app.buttons["originalToggle"].tap();capture(scene+"-before");app.buttons["originalToggle"].tap()
   app.buttons["effectMenu"].tap();app.buttons["Pixelate"].tap();waitForRender(app);capture(scene+"-pixelate")
   app.buttons["effectMenu"].tap();app.buttons["Redact"].tap();waitForRender(app);capture(scene+"-redact")
   app.buttons["pillar_watermark"].tap();app.buttons["watermarkAdd"].tap();waitForRender(app)
   app.buttons["watermarkText"].tap();app.buttons["watermarkClearText"].tap()
   let field=app.textFields["watermarkTextField"].exists ? app.textFields["watermarkTextField"] : app.textViews["watermarkTextField"]
   field.tap();field.typeText(scene == "plate" ? "FOR SALE" : scene == "document" ? "REVIEW COPY" : "PRIVATE PREVIEW")
   app.buttons["watermarkApplyText"].tap();waitForRender(app);capture(scene+"-watermark")
   app.buttons["pillar_metadata"].tap();app.buttons["metadataRemove"].tap();waitForRender(app);capture(scene+"-metadata")
   print("VISUAL_END \(scene) \(Date().timeIntervalSince1970)")
  }
 }
}
