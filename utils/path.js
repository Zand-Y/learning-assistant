(() => {
  // 同源或跨源都只比较 WindowProxy 身份和序号，不读取其他框架的 document。
  function indexOfFrame(parentWindow, child) {
    if (!child) return -1;
    for (let i = 0; i < parentWindow.length; i++) {
      if (parentWindow[i] === child) return i;
    }
    return -1;
  }
  LA.path = () => {
    let here = window;
    const path = [];
    while (here !== top && path.length < 32) {
      const index = indexOfFrame(here.parent, here);
      if (index < 0) return null; // DOM 替换时，旧窗口可能已脱离。
      path.unshift(index);
      here = here.parent;
    }
    return here === top ? ['0', ...path].join('.') : null;
  };

  LA.indexOfFrame = indexOfFrame;
})();
