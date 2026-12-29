export interface InputCallbacks {
  onLockChange?: (locked: boolean) => void;
  onForcePause?: () => void;
  onToggleDebug?: () => void;
  onUnlockedKeyDown?: (code: string) => void;
}

/**
 * Manages keyboard, mouse, wheel, pointer lock, and tab-visibility pause hooks.
 * Clears pressed keys whenever focus or pointer lock is lost to prevent stuck input.
 */
export class InputManager {
  private readonly keysDown = new Set<string>();
  private readonly keysPressed = new Set<string>();
  private readonly mouseButtonsDown = new Set<number>();
  private readonly mouseButtonsPressed = new Set<number>();

  private mouseDeltaX = 0;
  private mouseDeltaY = 0;
  private wheelDelta = 0;
  private locked = false;
  private keyCaptureCallback: ((code: string | null) => void) | null = null;

  private readonly handleKeyDownBound: (e: KeyboardEvent) => void;
  private readonly handleKeyUpBound: (e: KeyboardEvent) => void;
  private readonly handleMouseMoveBound: (e: MouseEvent) => void;
  private readonly handleMouseDownBound: (e: MouseEvent) => void;
  private readonly handleMouseUpBound: (e: MouseEvent) => void;
  private readonly handleWheelBound: (e: WheelEvent) => void;
  private readonly handleContextMenuBound: (e: MouseEvent) => void;
  private readonly handlePointerLockChangeBound: () => void;
  private readonly handlePointerLockErrorBound: () => void;
  private readonly handleVisibilityChangeBound: () => void;
  private readonly handleWindowBlurBound: () => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly callbacks: InputCallbacks = {},
  ) {
    this.handleKeyDownBound = this.handleKeyDown.bind(this);
    this.handleKeyUpBound = this.handleKeyUp.bind(this);
    this.handleMouseMoveBound = this.handleMouseMove.bind(this);
    this.handleMouseDownBound = this.handleMouseDown.bind(this);
    this.handleMouseUpBound = this.handleMouseUp.bind(this);
    this.handleWheelBound = this.handleWheel.bind(this);
    this.handleContextMenuBound = (e) => e.preventDefault();
    this.handlePointerLockChangeBound = this.handlePointerLockChange.bind(this);
    this.handlePointerLockErrorBound = this.handlePointerLockError.bind(this);
    this.handleVisibilityChangeBound = this.handleVisibilityChange.bind(this);
    this.handleWindowBlurBound = this.handleWindowBlur.bind(this);

    window.addEventListener('keydown', this.handleKeyDownBound);
    window.addEventListener('keyup', this.handleKeyUpBound);
    window.addEventListener('mousemove', this.handleMouseMoveBound);
    this.canvas.addEventListener('mousedown', this.handleMouseDownBound);
    window.addEventListener('mouseup', this.handleMouseUpBound);
    this.canvas.addEventListener('wheel', this.handleWheelBound, { passive: false });
    this.canvas.addEventListener('contextmenu', this.handleContextMenuBound);
    document.addEventListener('pointerlockchange', this.handlePointerLockChangeBound);
    document.addEventListener('pointerlockerror', this.handlePointerLockErrorBound);
    document.addEventListener('visibilitychange', this.handleVisibilityChangeBound);
    window.addEventListener('blur', this.handleWindowBlurBound);
  }

  public isPointerLocked(): boolean {
    return this.locked;
  }

  public startKeyCapture(callback: (code: string | null) => void): void {
    this.keyCaptureCallback = callback;
  }

  public cancelKeyCapture(): void {
    this.keyCaptureCallback = null;
  }

  public requestPointerLock(): void {
    try {
      const maybePromise = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          // User canceled or browser blocked pointer lock request.
        });
      }
    } catch {
      // Ignore unsupported/blocked pointer lock exceptions gracefully.
    }
  }

  public exitPointerLock(): void {
    try {
      if (document.pointerLockElement === this.canvas) {
        document.exitPointerLock();
      }
    } catch {
      // Ignore errors if already unlocked.
    }
  }

  public isKeyDown(code: string): boolean {
    return this.keysDown.has(code);
  }

  public consumeKeyPress(code: string): boolean {
    if (this.keysPressed.has(code)) {
      this.keysPressed.delete(code);
      return true;
    }
    return false;
  }

  public isMouseButtonDown(button: number): boolean {
    return this.mouseButtonsDown.has(button);
  }

  public consumeMouseButtonPress(button: number): boolean {
    if (this.mouseButtonsPressed.has(button)) {
      this.mouseButtonsPressed.delete(button);
      return true;
    }
    return false;
  }

  public consumeMouseDelta(): { x: number; y: number } {
    const x = this.mouseDeltaX;
    const y = this.mouseDeltaY;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    return { x, y };
  }

  public consumeWheelDelta(): number {
    const delta = this.wheelDelta;
    this.wheelDelta = 0;
    return delta;
  }

  public endFrame(): void {
    this.keysPressed.clear();
    this.mouseButtonsPressed.clear();
  }

  public clearAllInputs(): void {
    this.keysDown.clear();
    this.keysPressed.clear();
    this.mouseButtonsDown.clear();
    this.mouseButtonsPressed.clear();
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.wheelDelta = 0;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    window.removeEventListener('mousemove', this.handleMouseMoveBound);
    this.canvas.removeEventListener('mousedown', this.handleMouseDownBound);
    window.removeEventListener('mouseup', this.handleMouseUpBound);
    this.canvas.removeEventListener('wheel', this.handleWheelBound);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenuBound);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChangeBound);
    document.removeEventListener('pointerlockerror', this.handlePointerLockErrorBound);
    document.removeEventListener('visibilitychange', this.handleVisibilityChangeBound);
    window.removeEventListener('blur', this.handleWindowBlurBound);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (this.keyCaptureCallback) {
      e.preventDefault();
      e.stopPropagation();
      const cb = this.keyCaptureCallback;
      this.keyCaptureCallback = null;
      cb(e.code === 'Escape' ? null : e.code);
      return;
    }

    if (e.code === 'F3') {
      e.preventDefault();
      if (!e.repeat) {
        this.callbacks.onToggleDebug?.();
      }
      return;
    }

    if (
      this.locked &&
      (e.code === 'Space' || e.code === 'Tab' || e.code === 'ArrowUp' || e.code === 'ArrowDown')
    ) {
      e.preventDefault();
    }

    if (!this.locked) {
      if (!e.repeat) {
        const target = e.target;
        const tag = target instanceof Element ? target.tagName.toUpperCase() : '';
        const isEditable =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          (target instanceof HTMLElement && target.isContentEditable);
        if (!isEditable) {
          this.callbacks.onUnlockedKeyDown?.(e.code);
        }
      }
      return;
    }

    if (!this.keysDown.has(e.code)) {
      this.keysPressed.add(e.code);
    }
    this.keysDown.add(e.code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysDown.delete(e.code);
  }

  private handleMouseMove(e: MouseEvent): void {
    if (!this.locked) return;
    // Guard against occasional browser spikes when pointer lock first engages.
    const dx = Math.abs(e.movementX) > 250 ? 0 : e.movementX;
    const dy = Math.abs(e.movementY) > 250 ? 0 : e.movementY;
    this.mouseDeltaX += dx;
    this.mouseDeltaY += dy;
  }

  private handleMouseDown(e: MouseEvent): void {
    if (!this.locked) return;
    if (!this.mouseButtonsDown.has(e.button)) {
      this.mouseButtonsPressed.add(e.button);
    }
    this.mouseButtonsDown.add(e.button);
  }

  private handleMouseUp(e: MouseEvent): void {
    this.mouseButtonsDown.delete(e.button);
  }

  private handleWheel(e: WheelEvent): void {
    if (!this.locked) return;
    e.preventDefault();
    this.wheelDelta += Math.sign(e.deltaY);
  }

  private handlePointerLockChange(): void {
    const isLocked = document.pointerLockElement === this.canvas;
    this.locked = isLocked;
    if (!isLocked) {
      this.clearAllInputs();
    }
    this.callbacks.onLockChange?.(isLocked);
  }

  private handlePointerLockError(): void {
    this.locked = false;
    this.clearAllInputs();
    this.callbacks.onLockChange?.(false);
  }

  private handleVisibilityChange(): void {
    if (document.hidden) {
      this.clearAllInputs();
      if (this.locked) {
        this.exitPointerLock();
      }
      this.callbacks.onForcePause?.();
    }
  }

  private handleWindowBlur(): void {
    this.clearAllInputs();
    if (this.locked) {
      this.exitPointerLock();
    }
    this.callbacks.onForcePause?.();
  }
}
