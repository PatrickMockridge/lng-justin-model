export function serialQueue(work) {
  let tail = Promise.resolve();
  return (item) => {
    const run = tail.then(() => work(item));
    tail = run.catch(() => {});
    return run;
  };
}
