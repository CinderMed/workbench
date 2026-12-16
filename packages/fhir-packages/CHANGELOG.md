# @cindermed/fhir-packages

## 0.1.1

### Patch Changes

- Updated dependencies [0f5b237]
  - @cindermed/fhir-defs@0.3.0

## 0.1.0

### Minor Changes

- b2b82c8: The FHIR package loader of the CLI is now the package `@cindermed/fhir-packages`, shared with the API (ADR-0030). It can also look for packages in extra folders before the cache (`localDirs`) and install an uploaded package tarball with the same checks as a download (`installPackage`), keeping its SHA-256 for the export manifest. The CLI behaves as before.
