(() => {
  function runner(success = () => {}, failure = console.error) {
    return new Proxy(
      {},
      {
        get(_, method) {
          if (method === "withSuccessHandler")
            return (handler) => runner(handler, failure);
          if (method === "withFailureHandler")
            return (handler) => runner(success, handler);
          return (...args) => {
            fetch("/rpc", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ method, args }),
            })
              .then(async (response) => {
                const payload = await response.json();
                if (!response.ok) throw new Error(payload.error);
                return payload.result;
              })
              .then(success, failure);
          };
        },
      },
    );
  }
  window.google = { script: { run: runner() } };
})();
