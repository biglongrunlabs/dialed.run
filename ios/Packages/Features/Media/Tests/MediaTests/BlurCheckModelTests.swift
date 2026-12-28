import DialedDomain
import DialedPlatform
import Foundation
@testable import Media
import Synchronization
import Testing

@MainActor
struct BlurCheckModelTests {
  /// In the middle of the card, and in its middle cell.
  private static let face = PhotoRegion(left: 100, top: 140, width: 40, height: 40)
  private static let nothing = "Auto-blur found nothing to cover. Tap the photo or a cell to blur an area."

  private let lab = PhotoLab()
  private let preference = ToldPreference()

  private func make(_ load: @escaping OriginalLoad = PhotoLab.card) -> BlurCheckModel {
    BlurCheckModel(tools: lab.tools, preference: preference, load: load)
  }

  /// Does what each step asks until nothing new is asked, as the view does.
  private func settle(_ model: BlurCheckModel) async {
    var done: BlurCheckModel.Step?
    while model.step != done {
      done = model.step
      await model.prepare()
    }
  }

  private func ready(faces: [PhotoRegion]? = []) async -> BlurCheckModel {
    lab.tell { $0.faces = faces }
    let model = make()
    await settle(model)
    return model
  }

  @Test func `it says it is looking until the phone has looked`() async {
    let model = make()
    #expect(model.isLooking)
    #expect(model.step == .opening(1))
    #expect(model.sentence == Forms(shown: "Checking this photo…", said: "Checking this photo"))
    #expect(model.aspect == nil)
    #expect(!model.takesTaps)
    #expect(!model.hasChanged)
    #expect(await model.finished() == nil, "nothing leaves before the look")

    // What is pressed early does nothing.
    model.tap(across: 0.5, down: 0.5)
    model.toggle(.middle)
    #expect(!model.isCovered(.middle))

    await settle(model)
    #expect(!model.isLooking)
    #expect(model.sentence?.said == Self.nothing)
    #expect(model.aspect == 0.75)
    #expect(model.takesTaps)
    #expect(model.shown?.covered == 0)
    #expect(model.failure == nil)
  }

  @Test func `a face is covered, and taking it off is a change`() async {
    let model = await ready(faces: [Self.face])
    #expect(model.sentence?.said == "Auto-blur covered 1 area. Tap the photo or a cell to change it.")
    #expect(model.isCovered(.middle))
    #expect(model.shown?.covered == 1)
    #expect(model.picture == PhotoLab.start + Data(count: 1), "the view shows what would be sent")
    #expect(model.shown?.blur == .checked)
    #expect(!model.hasChanged)

    model.tap(across: 0.5, down: 0.5)
    await settle(model)
    #expect(model.sentence?.said == "Nothing is covered now. Tap the photo or a cell to blur an area.")
    #expect(!model.isCovered(.middle))
    #expect(model.shown?.covered == 0)
    #expect(model.hasChanged)
  }

  @Test func `a tap lands on the same part of the photo`() async {
    let model = await ready()
    // The far corner's cell holds only what was put in the whole of it, so the
    // spot is found by tapping it again a little way off.
    model.tap(across: 0.25, down: 0.75)
    #expect(model.sentence?.said == "You covered 1 area. Tap one to undo.")
    model.tap(across: 0.25 + 10.0 / 240, down: 0.75 - 10.0 / 320)
    #expect(model.sentence?.said == Self.nothing)
    #expect(!model.hasChanged, "it is as it was")
  }

  @Test func `a cell covers its ninth, and uncovers it`() async {
    let model = await ready(faces: [Self.face])
    model.toggle(.topLeft)
    await settle(model)
    #expect(model.isCovered(.topLeft))
    #expect(model.sentence?.said == "Auto-blur covered 1 area. You covered 1 more. Tap one to undo.")
    #expect(model.shown?.covered == 2)
    model.toggle(.topLeft)
    #expect(!model.isCovered(.topLeft))
  }

  @Test func `a phone that cannot look says so`() async {
    let model = await ready(faces: nil)
    #expect(model.sentence?.said == "Auto-blur couldn't check this photo. Tap anything you want covered.")
    #expect(model.shown?.blur == .unchecked)
  }

  @Test func `with blur off the photo stays in view, uncovered, and takes no taps`() async {
    let model = await ready(faces: [Self.face])
    model.setBlur(false)
    #expect(!preference.isBlurOn())
    await settle(model)
    #expect(model.sentence?.said == "Faces won't be blurred. Anyone in this photo can be recognised.")
    #expect(model.shown?.covered == 0)
    #expect(model.shown?.blur == .off)
    #expect(!model.takesTaps)
    model.tap(across: 0.1, down: 0.1)
    #expect(!model.hasChanged)

    model.setBlur(true)
    #expect(preference.isBlurOn())
    await settle(model)
    #expect(model.shown?.covered == 1)
  }

  @Test func `what the runner covered is still covered once blur is back on`() async {
    let model = await ready(faces: [Self.face])
    model.tap(across: 0.1, down: 0.1)
    model.toggle(.bottomRight)
    await settle(model)
    #expect(model.shown?.covered == 3)

    model.setBlur(false)
    await settle(model)
    #expect(model.shown?.covered == 0)

    model.setBlur(true)
    await settle(model)
    #expect(model.isCovered(.middle) && model.isCovered(.bottomRight))
    #expect(model.sentence?.said == "Auto-blur covered 1 area. You covered 2 more. Tap one to undo.")
    #expect(await model.finished()?.covered == 3)
  }

  @Test func `blur that was off stays off for the next photo`() async {
    preference.remember(isBlurOn: false)
    let model = await ready(faces: [Self.face])
    #expect(!model.isBlurOn)
    #expect(await model.finished()?.blur == .off)
  }

  @Test func `a switch turned while the phone looks is kept`() async {
    let model = make()
    let asked = model.step
    model.setBlur(false)
    #expect(model.step == asked, "it does not look again")
    await settle(model)
    #expect(await model.finished()?.blur == .off)
  }

  @Test func `a photo that cannot be read says so, and asks for nothing more`() async {
    for load: OriginalLoad in [{ nil }, { throw Broken() }] {
      let model = make(load)
      await settle(model)
      #expect(model.failure?.text == "This photo couldn't be prepared. Pick another photo.")
      #expect(model.sentence == nil)
      #expect(!model.isLooking)
      #expect(model.step == .nothing)
      await model.prepare()
      #expect(await model.finished() == nil)
    }
  }

  @Test func `a photo that cannot be made says which way`() async {
    lab.tell { $0.canDraw = false }
    let model = await ready()
    #expect(model.failure?.text == "This photo couldn't be prepared. Pick another photo.")
    #expect(model.shown == nil)
    #expect(await model.finished() == nil)

    model.setBlur(false)
    #expect(model.failure == nil, "it has not been tried")
    await settle(model)
    #expect(
      model.failure?.text
        == "This photo couldn't be prepared without blur. Turn blur on, or pick another photo."
    )

    lab.tell { $0.canDraw = true }
    model.setBlur(true)
    await settle(model)
    #expect(model.failure == nil)
    #expect(model.shown != nil)
  }

  @Test func `the same look is drawn once`() async {
    let model = await ready()
    await model.prepare()
    #expect(await model.finished() != nil)
    #expect(lab.state.withLock(\.drawn) == 1)
  }

  @Test func `using it draws what was just tapped`() async {
    let model = await ready()
    model.tap(across: 0.5, down: 0.5)
    #expect(await model.finished()?.covered == 1)
  }

  @Test func `a photo drawn for an earlier look is dropped`() async {
    let model = await ready()
    let shown = model.shown
    let (starts, start) = AsyncStream.makeStream(of: Void.self)
    let goOn = DispatchSemaphore(value: 0)
    lab.tell {
      $0.during = {
        start.yield()
        goOn.wait()
      }
    }
    model.tap(across: 0.5, down: 0.5)
    async let early = model.finished()
    for await _ in starts {
      break
    }
    model.toggle(.topLeft)
    goOn.signal()
    #expect(await early == nil)
    #expect(model.shown == shown, "the one before stays in view")
    #expect(await model.finished()?.covered == 2)
  }

  @Test func `a photo drawn before it was replaced is not taken for the next one`() async {
    let model = make()
    await model.prepare()
    let (starts, start) = AsyncStream.makeStream(of: Void.self)
    let goOn = DispatchSemaphore(value: 0)
    lab.tell {
      $0.during = {
        start.yield()
        goOn.wait()
      }
    }
    async let early = model.finished()
    for await _ in starts {
      break
    }
    // The same size, with as little to cover.
    model.replace(with: PhotoLab.card)
    await model.prepare()
    goOn.signal()
    #expect(await early == nil)
    #expect(model.shown == nil)
    #expect(await model.finished() != nil)
  }

  @Test func `another photo starts over`() async {
    let model = await ready(faces: [Self.face])
    model.tap(across: 0.5, down: 0.5)
    model.replace(with: PhotoLab.card)
    #expect(model.step == .opening(2))
    #expect(model.isLooking)
    #expect(model.shown == nil)
    #expect(!model.hasChanged)
    await settle(model)
    #expect(model.shown?.covered == 1)

    model.replace { nil }
    await settle(model)
    #expect(model.failure != nil)
    model.replace(with: PhotoLab.card)
    #expect(model.failure == nil)
  }

  @Test(arguments: [true, false])
  func `what is learned of a photo that was replaced is dropped`(canRead: Bool) async {
    let model = make()
    model.replace { @MainActor in
      model.replace(with: PhotoLab.card)
      return canRead ? try await PhotoLab.card() : nil
    }
    await model.prepare()
    #expect(model.step == .opening(3))
    #expect(model.isLooking)
    #expect(model.failure == nil)
  }

  @Test func `a look that is called off is no failure`() async {
    let model = make { throw CancellationError() }
    await model.prepare()
    #expect(model.isLooking)
    #expect(model.failure == nil)
  }
}
