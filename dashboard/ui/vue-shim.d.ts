// Vue single-file components, for the type check of the widget entries; Vite compiles them (build.mjs).
declare module '*.vue' {
  const component: unknown;
  export default component;
}
