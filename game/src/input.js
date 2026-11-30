// Keyboard and mouse: WASD or arrows to move, the mouse to aim the axe,
// click or Space to swing, E to gather, B to build, 1 and 2 to eat.
export function createInput(canvas) {
  const keys = new Set();
  const mouse = { x: 480, y: 300, down: false, clicked: false };
  const pressed = new Set();
  let onKey = null;

  function keyName(event) {
    return event.key.length === 1 ? event.key.toLowerCase() : event.key;
  }
  window.addEventListener('keydown', (event) => {
    const name = keyName(event);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(event.key)) {
      event.preventDefault();
    }
    if (!event.repeat) {
      keys.add(name);
      pressed.add(name);
      if (onKey !== null) onKey(name);
    }
  });
  window.addEventListener('keyup', (event) => {
    keys.delete(keyName(event));
  });
  window.addEventListener('blur', () => {
    keys.clear();
  });
  canvas.addEventListener('mousemove', (event) => {
    const rect = canvas.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    mouse.y = ((event.clientY - rect.top) / rect.height) * canvas.height;
  });
  canvas.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return;
    mouse.down = true;
    mouse.clicked = true;
  });
  window.addEventListener('mouseup', () => {
    mouse.down = false;
  });

  function moveVector() {
    let mx = 0;
    let my = 0;
    if (keys.has('a') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('d') || keys.has('ArrowRight')) mx += 1;
    if (keys.has('w') || keys.has('ArrowUp')) my -= 1;
    if (keys.has('s') || keys.has('ArrowDown')) my += 1;
    return { mx, my };
  }
  function takePressed(name) {
    if (pressed.has(name)) {
      pressed.delete(name);
      return true;
    }
    return false;
  }
  function takeClick() {
    if (mouse.clicked) {
      mouse.clicked = false;
      return true;
    }
    return false;
  }
  function setKeyHandler(handler) {
    onKey = handler;
  }
  return { keys, mouse, moveVector, takePressed, takeClick, setKeyHandler };
}
