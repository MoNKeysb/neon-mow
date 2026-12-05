// Event queue: the engine pushes, the renderer drains. Event objects are flat: {type, t, ...data}.
(function () {
  G.Events = {
    create() {
      let list = [];
      let t = 0;
      return {
        push(type, data) { list.push(Object.assign({ type, t: t++ }, data || {})); },
        drain() { const out = list; list = []; return out; },
        peek() { return list; },
        get count() { return list.length; },
      };
    },
  };
})();
