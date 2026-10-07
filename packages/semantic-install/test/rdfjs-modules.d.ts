// Minimal type declarations for the RDF/JS packages that HealthyData validates with and that
// ship without types. Only what the tests use is declared.

declare module '@rdfjs/data-model' {
  import type { DataFactory } from '@rdfjs/types';

  const factory: DataFactory;
  export default factory;
}

declare module '@rdfjs/dataset' {
  import type { DatasetCore, Quad } from '@rdfjs/types';

  const datasets: { dataset(quads?: Iterable<Quad>): DatasetCore };
  export default datasets;
}

declare module 'shacl-engine' {
  import type { DatasetCore, Term } from '@rdfjs/types';

  export interface ValidationResult {
    readonly focusNode: { readonly term: Term };
    readonly path?: readonly { readonly predicates?: readonly Term[] }[];
    readonly constraintComponent: Term;
    readonly severity: Term;
    readonly shape: { readonly ptr: { readonly term: Term } };
  }

  export interface ValidationReport {
    readonly conforms: boolean;
    readonly results: readonly ValidationResult[];
  }

  export class Validator {
    constructor(shapes: DatasetCore, options: { factory: unknown; details?: boolean });
    validate(data: { dataset: DatasetCore }): Promise<ValidationReport>;
  }
}
