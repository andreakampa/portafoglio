import { describe, expect, it } from 'vitest'
import { gestureFor, pinchRange, selectRange } from './chartZoom'

describe('selectRange (trascinamento col mouse)', () => {
  it('ordina gli estremi e li tiene dentro il grafico', () => {
    expect(selectRange(80, 20.4, 100)).toEqual([20, 80])
    expect(selectRange(-5, 50, 100)).toEqual([0, 50])
  })
  it('un tratto troppo corto non cambia nulla', () => {
    expect(selectRange(10, 12, 100)).toBeUndefined()
  })
  it('tutto il periodo = nessun ingrandimento', () => {
    expect(selectRange(0, 99, 100)).toBeNull()
  })
})

describe('pinchRange (due dita)', () => {
  it('allargando le dita ingrandisce attorno al giorno sotto le dita', () => {
    expect(pinchRange(null, 50, 2, 101)).toEqual([25, 75])
    expect(pinchRange(null, 0, 4, 101)).toEqual([0, 25])
  })
  it('non esce dal grafico e non scende sotto il minimo di giorni', () => {
    expect(pinchRange([90, 100], 99, 0.5, 101)).toEqual([80, 100])
    expect(pinchRange([40, 60], 50, 100, 101)).toEqual([48, 52])
  })
  it('stringendo abbastanza torna a tutto il periodo', () => {
    expect(pinchRange([25, 75], 50, 0.3, 101)).toBeNull()
  })
})

describe('gestureFor (cosa fa il trascinamento)', () => {
  const g = (pointerType: string, o: Partial<{ button: number; shiftKey: boolean; measureMode: boolean }> = {}) =>
    gestureFor({ pointerType, button: 0, shiftKey: false, measureMode: false, ...o })
  it('mouse: trascinare ingrandisce, Shift + trascina misura (come TradingView)', () => {
    expect(g('mouse')).toBe('zoom')
    expect(g('mouse', { shiftKey: true })).toBe('measure')
  })
  it('con il pulsante Misura acceso misura anche col mouse senza Shift', () => {
    expect(g('mouse', { measureMode: true })).toBe('measure')
  })
  it('tasto destro o centrale del mouse: solo lettura', () => {
    expect(g('mouse', { button: 2, shiftKey: true })).toBe('read')
  })
  it('dito: legge i valori, misura solo col pulsante Misura acceso', () => {
    expect(g('touch')).toBe('read')
    expect(g('touch', { measureMode: true })).toBe('measure')
    expect(g('pen', { measureMode: true })).toBe('measure')
  })
})
