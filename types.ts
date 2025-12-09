
export type TreeState = 'CHAOS' | 'FORMED';

export interface TreeColors {
  bottom: string;
  top: string;
}

export type GestureType = 'OPEN' | 'CLOSED' | 'POINT' | 'PINCH' | 'NONE';

export interface HandGesture {
  gesture: GestureType;
  position: { x: number; y: number }; // Normalized -1 to 1
  isDetected: boolean;
  handSize: number;
}
