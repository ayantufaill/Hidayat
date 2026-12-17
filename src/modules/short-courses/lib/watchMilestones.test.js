import { describe, it, expect } from 'vitest'
import { shouldSaveProgress, isWatchComplete, toWatchPercent, COMPLETE_AT } from './watchMilestones'

describe('toWatchPercent', () => {
  it('rounds and clamps to 0..100', () => {
    expect(toWatchPercent(30, 120)).toBe(25)
    expect(toWatchPercent(130, 120)).toBe(100)
    expect(toWatchPercent(-5, 120)).toBe(0)
  })

  it('returns 0 when duration is unknown', () => {
    expect(toWatchPercent(10, 0)).toBe(0)
    expect(toWatchPercent(10, NaN)).toBe(0)
  })
})

describe('shouldSaveProgress', () => {
  it('saves when a milestone is crossed', () => {
    expect(shouldSaveProgress(0, 25)).toBe(true)
    expect(shouldSaveProgress(25, 51)).toBe(true)
  })

  it('does not save between milestones', () => {
    expect(shouldSaveProgress(0, 24)).toBe(false)
    expect(shouldSaveProgress(25, 49)).toBe(false)
  })

  it('does not save the same milestone twice', () => {
    expect(shouldSaveProgress(50, 50)).toBe(false)
    expect(shouldSaveProgress(52, 60)).toBe(false)
  })

  it('never saves a lower value after rewinding', () => {
    expect(shouldSaveProgress(75, 30)).toBe(false)
  })

  it('saves once when a seek jumps over several milestones', () => {
    expect(shouldSaveProgress(0, 80)).toBe(true)
    expect(shouldSaveProgress(80, 85)).toBe(false)
  })
})

describe('isWatchComplete', () => {
  it(`completes at ${COMPLETE_AT}% and above`, () => {
    expect(isWatchComplete(89)).toBe(false)
    expect(isWatchComplete(90)).toBe(true)
    expect(isWatchComplete(100)).toBe(true)
  })
})
