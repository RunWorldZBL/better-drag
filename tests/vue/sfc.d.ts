// The standalone starter runs vue-tsc against the actual template during npm run build.
declare module '*.vue' {
  const component: import('vue').DefineComponent
  export default component
}
