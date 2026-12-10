/**
 * 键盘输入采集与操纵杆指数平滑滤波模块（src/input.js）
 * 将离散按键平滑映射为连续俯仰、滚转、偏航与油门控制量，提升手部操控质感。
 */
// Keyboard state. Stick inputs are smoothed so a key press feels like moving a real control stick.
const NO_SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

export class Input {
  constructor() {
    this.down = new Set();
    this.pressed = new Set(); // keys pressed since the last frame
    this.pitch = 0; // -1 nose down .. +1 nose up
    this.roll = 0; // -1 left .. +1 right
    this.yaw = 0; // -1 left .. +1 right
    this.throttle = 0; // -1 decrease, 0 hold, +1 increase
    this.brake = 0;
    this.invertPitch = false;

    window.addEventListener('keydown', (event) => {
      if (NO_SCROLL_KEYS.has(event.code)) event.preventDefault();
      if (!event.repeat) this.pressed.add(event.code);
      this.down.add(event.code);
    });
    window.addEventListener('keyup', (event) => this.down.delete(event.code));
    window.addEventListener('blur', () => this.down.clear());
  }

  isDown(...codes) {
    return codes.some((code) => this.down.has(code));
  }

  axis(negative, positive) {
    return (this.isDown(...positive) ? 1 : 0) - (this.isDown(...negative) ? 1 : 0);
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  update(dt) {
    // W / Up pushes the stick forward (nose down), S / Down pulls it back (nose up)
    let pitch = this.axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
    if (this.invertPitch) pitch = -pitch;
    const roll = this.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    const yaw = this.axis(['KeyQ'], ['KeyE']);

    const k = 1 - Math.exp(-dt * 7);
    this.pitch += (pitch - this.pitch) * k;
    this.roll += (roll - this.roll) * k;
    this.yaw += (yaw - this.yaw) * k;
    this.throttle = this.axis(['KeyF', 'Minus', 'NumpadSubtract'], ['KeyR', 'Equal', 'NumpadAdd']);
    this.brake = this.isDown('Space', 'KeyB') ? 1 : 0;
  }

  endFrame() {
    this.pressed.clear();
  }
}
