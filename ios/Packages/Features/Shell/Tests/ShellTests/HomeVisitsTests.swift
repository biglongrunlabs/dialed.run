import DialedDesignCore
import DialedDomain
import DialedPlatform
import Foundation
import Shell
import Testing

@MainActor
struct HomeVisitsTests {
  private let inbox = RouteInbox()
  private let drafts = Drafts { true }
  private let run = UUID()
  private let visits: HomeVisits

  init() {
    visits = HomeVisits(inbox: inbox, drafts: drafts)
  }

  private func home() -> HomeModel {
    let home = HomeModel(logsRunsHere: true, visit: visits.visit) {} signOut: {}
    home.appeared()
    return home
  }

  private func follow() {
    visits.follow()
    visits.arrive()
  }

  @Test func `the app starts on the feed, and goes nowhere by itself`() {
    #expect(!visits.isDue)
    follow()
    #expect(visits.visit.id == 0)
    #expect(home().tab == .feed)
    #expect(!home().isLoggingRun)
  }

  @Test func `a tapped notification starts the tabs again at its run, once`() {
    inbox.open(.finishedRun(run))
    #expect(visits.isDue)
    follow()
    #expect(visits.visit.id == 1)
    #expect(home().isLoggingRun)
    #expect(home().runToLog == run)
    #expect(!visits.isDue)
    follow()
    #expect(visits.visit.id == 1)
  }

  @Test func `the tabs stay as they are until nothing lies over them`() {
    inbox.open(.finishedRun(run))
    visits.follow()
    #expect(visits.visit.id == 0)
    inbox.open(.notificationSettings)
    visits.follow()
    #expect(visits.next?.id == 2)
    visits.arrive()
    #expect(visits.visit.id == 2)
    #expect(visits.next == nil)
  }

  @Test func `the run opens once the tabs are there, and once only`() {
    inbox.open(.finishedRun(run))
    follow()
    let home = HomeModel(logsRunsHere: true, visit: visits.visit) {} signOut: {}
    #expect(!home.isLoggingRun)
    home.appeared()
    #expect(home.isLoggingRun)
    home.isLoggingRun = false
    home.appeared()
    #expect(!home.isLoggingRun)
  }

  @Test func `the same notification tapped again is a new visit`() {
    for visit in 1 ... 2 {
      inbox.open(.finishedRun(run))
      follow()
      #expect(visits.visit.id == visit)
    }
  }

  @Test func `the next stay starts on the feed, and not at the run of the one before`() {
    inbox.open(.finishedRun(run))
    follow()
    let next = HomeVisits(inbox: inbox, drafts: drafts)
    #expect(!next.isDue)
    let home = HomeModel(logsRunsHere: true, visit: next.visit) {} signOut: {}
    home.appeared()
    #expect(!home.isLoggingRun)
  }

  @Test func `the settings of the notifications are under You`() {
    inbox.open(.notificationSettings)
    follow()
    #expect(visits.visit.id == 1)
    #expect(home().tab == .you)
    #expect(!home().isLoggingRun)
  }

  @Test func `a form with something in it is asked about first`() {
    let hold = DraftHold()
    drafts.hold(hold, hasWork: true)
    inbox.open(.finishedRun(run))
    follow()
    #expect(drafts.isAskingToLeave)
    #expect(visits.visit.id == 0)
    visits.arrive()
    drafts.discard()
    #expect(visits.visit.id == 0)
    visits.arrive()
    #expect(visits.visit.id == 1)
  }

  @Test func `what lies over a form is finished before the place is gone to`() {
    drafts.show(.logIn)
    inbox.open(.finishedRun(run))
    #expect(!visits.isDue)
    follow()
    #expect(visits.visit.id == 0)
    drafts.show(nil)
    #expect(visits.isDue)
    follow()
    #expect(visits.visit.id == 1)
  }
}
