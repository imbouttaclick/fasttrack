/// <reference types="vite/client" />

declare module "bootstrap" {
  export class Toast {
    constructor(element: Element, options?: { delay?: number; autohide?: boolean });
    show(): void;
  }
}
