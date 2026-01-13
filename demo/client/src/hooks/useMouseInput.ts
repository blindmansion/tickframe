/**
 * Mouse Input Hook - Track mouse position relative to canvas.
 */

import { useEffect, useRef, type RefObject } from "react";

export interface MousePosition {
  x: number;
  y: number;
}

/**
 * Hook to track mouse position relative to a canvas element.
 */
export function useMouseInput(
  canvasRef: RefObject<HTMLCanvasElement | null>
): RefObject<MousePosition> {
  const mousePos = useRef<MousePosition>({ x: 0, y: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      mousePos.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
    };

    canvas.addEventListener("mousemove", handleMouseMove);
    return () => canvas.removeEventListener("mousemove", handleMouseMove);
  }, [canvasRef]);

  return mousePos;
}
