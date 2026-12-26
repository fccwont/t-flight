// Keyboard + mouse input with pointer lock (click the canvas to capture the mouse).
(function () {
  const TE = window.TE;

  class Input {
    constructor(canvas, { pointerLock = true } = {}) {
      this.canvas = canvas;
      this.keys = new Set();
      this.pressed = new Set(); // keys that went down this frame
      this.mouseDX = 0;
      this.mouseDY = 0;
      this.clicked = false; // left click while the pointer was locked

      window.addEventListener('keydown', (e) => {
        if (!this.keys.has(e.code)) this.pressed.add(e.code);
        this.keys.add(e.code);
        if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      });
      window.addEventListener('keyup', (e) => this.keys.delete(e.code));
      window.addEventListener('blur', () => this.keys.clear());

      canvas.addEventListener('mousedown', (e) => {
        if (!this.locked) {
          if (pointerLock) canvas.requestPointerLock();
        }
        else if (e.button === 0) this.clicked = true;
      });
      document.addEventListener('mousemove', (e) => {
        if (!this.locked) return;
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      });
    }

    get locked() {
      return document.pointerLockElement === this.canvas;
    }

    isDown(...codes) {
      return codes.some((c) => this.keys.has(c));
    }

    wasPressed(code) {
      return this.pressed.has(code);
    }

    endFrame() {
      this.pressed.clear();
      this.mouseDX = this.mouseDY = 0;
      this.clicked = false;
    }
  }

  TE.Input = Input;
})();
