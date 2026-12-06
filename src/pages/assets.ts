export type ClientAssets = {
  readonly scripts: readonly string[];
  readonly styles: readonly string[];
};

export type PageAssets = ClientAssets & { readonly avatar: string };
