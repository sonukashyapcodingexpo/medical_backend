/** Convert whole INR rupees to integer paise. */
export function inrToPaise(rupees: number): number {
  return Math.round(rupees * 100)
}

/** Parse display strings like "₹799" or "₹1,099" into paise. */
export function parseInrDisplayToPaise(display: string): number {
  const digits = display.replace(/[^\d]/g, '')
  const rupees = Number(digits || '0')
  return inrToPaise(rupees)
}
