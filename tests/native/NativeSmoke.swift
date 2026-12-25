import XCTest

final class NativeSmoke: XCTestCase {
  @MainActor
  func testDragTransformLifecycle() {
    let app = XCUIApplication()
    app.launch()
    let open = app.buttons["probe-button"]
    XCTAssertTrue(open.waitForExistence(timeout: 12))
    open.tap()
    let surface = app.descendants(matching: .any)["probe-surface"]
    XCTAssertTrue(surface.waitForExistence(timeout: 5))
    surface.pinch(withScale: 1.6, velocity: 2)
    let summary = app.staticTexts["probe-phases"].label
    XCTAssertTrue(summary.hasPrefix("start/update/end contacts=2 "), summary)
    XCTAssertTrue(summary.hasSuffix("matches=true"), summary)
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = "Native drag transform"
    shot.lifetime = .keepAlways
    add(shot)
    print("Native transform: \(summary)")
  }

  @MainActor
  func testPinchAndRotation() {
    let app = XCUIApplication()
    app.launch()
    let surface = app.descendants(matching: .any)["rotation"]
    XCTAssertTrue(surface.waitForExistence(timeout: 12))
    let details = app.staticTexts["details"]
    surface.pinch(withScale: 1.7, velocity: 2)
    let afterPinch = details.label
    XCTAssertTrue(afterPinch.contains("×"))
    XCTAssertFalse(afterPinch.hasPrefix("1.00×"))
    surface.rotate(.pi / 3, withVelocity: 1.5)
    XCTAssertNotEqual(details.label, afterPinch)
    XCTAssertFalse(details.label.hasSuffix(" 0°"))
  }

  @MainActor
  func testDragAndReset() {
    let app = XCUIApplication()
    app.launch()
    let tile = app.descendants(matching: .any)["tile"]
    XCTAssertTrue(tile.waitForExistence(timeout: 15))
    let initial = tile.frame.origin
    let from = tile.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
    from.press(forDuration: 0.2, thenDragTo: from.withOffset(CGVector(dx: 115, dy: 82)))
    let position = app.staticTexts["position"]
    XCTAssertTrue(position.label.hasPrefix("X "))
    XCTAssertGreaterThan(tile.frame.minX - initial.x, 70)
    XCTAssertGreaterThan(tile.frame.minY - initial.y, 50)
    let screenshot = XCTAttachment(screenshot: app.screenshot())
    screenshot.name = "After dragging"
    screenshot.lifetime = .keepAlways
    add(screenshot)
    app.buttons["reset"].tap()
    XCTAssertEqual(position.label, "Ready")
    XCTAssertEqual(tile.frame.minX, initial.x, accuracy: 1)
    XCTAssertEqual(tile.frame.minY, initial.y, accuracy: 1)
  }
}
