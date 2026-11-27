const config = {
  "*.{ts,tsx,mts,mjs}": ["eslint --cache --fix", "prettier --write"],
  "*.{json,css,yml,yaml}": "prettier --write",
};

export default config;
