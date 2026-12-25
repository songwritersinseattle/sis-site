declare module "*.jpg" {
  const url: string;
  export = url;
}

declare module "*.svg" {
  const url: string;
  export = url;
}

declare module "*.module.css" {
  const classes: { readonly [key: string]: string };
  export default classes;
}
