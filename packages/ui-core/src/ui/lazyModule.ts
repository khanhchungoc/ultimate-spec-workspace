export interface LazyModule<T> {
  /** Loads the module once. After a failure, the next call tries again. */
  load(): Promise<T>;
  /** The module when it is loaded already, else null. Lets a caller go on without an `await`. */
  readonly loaded: T | null;
}

/** A part of the app that is only loaded when it is first needed. */
export function lazyModule<T>(importModule: () => Promise<T>): LazyModule<T> {
  let promise: Promise<T> | null = null;
  let loaded: T | null = null;
  return {
    load() {
      if (!promise) {
        promise = importModule()
          .then((mod) => {
            loaded = mod;
            return mod;
          })
          .catch((err) => {
            promise = null;
            throw err;
          });
      }
      return promise;
    },
    get loaded() {
      return loaded;
    },
  };
}
