# @cindermed/fhir-packages

The Node side of [`@cindermed/fhir-defs`](../fhir-defs): FHIR packages in the FHIR package cache (`~/.fhir/packages`) or downloaded from packages.fhir.org, checked, read and built into the compact definition index (ADR-0013, ADR-0025). The CLI and the API use it; it reads and writes files, so it is not a domain package.

Part of [CinderMed](https://github.com/CinderMed/workbench), a workbench to map tabular datasets to FHIR and generate FML. Not published to npm yet: the packages are built and used from the repository.

Licensed under the Apache License 2.0 (`LICENSE`).
