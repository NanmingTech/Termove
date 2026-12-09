# Termove Documentation

This is the home for Termove's documentation site. This README is specifically about _building_ and contributing to the docs site. See the [documentation index](docs/index.mdx) for the content.

### Installation

Our docs are built using [Docusaurus](https://docusaurus.io/), a modern static website generator.

### Local Development

```sh
task docsite
```

This command starts a local development server and opens up a browser window. Most changes are reflected live without having to restart the server.

### Build

```sh
task docsite:build:public
```

This command generates static content into the `build` directory and can be served using any static contents hosting service.
