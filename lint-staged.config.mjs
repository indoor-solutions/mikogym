// The vendored upstream tree is byte-checked by scripts/verify-vendor.mjs and never reformatted or linted here.
const own = (files) => files.filter((f) => !/[\\/]vendor[\\/]opengym[\\/]/.test(f));
const quote = (files) => files.map((f) => JSON.stringify(f)).join(" ");

const config = {
  "*.{ts,tsx,mts,mjs}": (files) => {
    const mine = own(files);
    return mine.length
      ? [`eslint --cache --fix ${quote(mine)}`, `prettier --write ${quote(mine)}`]
      : [];
  },
  "*.{json,css,yml,yaml}": (files) => {
    const mine = own(files);
    return mine.length ? [`prettier --write ${quote(mine)}`] : [];
  },
};

export default config;
