// The import of a model file as a new model, as the library does it (Archi's File ▸ Open and
// Import): an .archimate file, an Open Exchange file, or an .architemplate file. A model that
// Archi's model checker refuses is reported once by "Error in model"; an accepted model with
// warnings shows them once before it opens (`ImportReport.tsx`); any other model opens at once.
// Both shells' libraries import through it.

import type { ImportResponse } from '@webarchi/app-api-client';
import { useState } from 'react';

import { ImportError, useImportModel } from '../api/queries.ts';
import { navigate } from '../routing.ts';

/** An accepted import with warnings, shown before its model opens. */
export interface WarnedImport {
  readonly id: string;
  readonly fileName: string;
  readonly result: ImportResponse;
}

export function useFileImport() {
  const importModel = useImportModel();
  const [warned, setWarned] = useState<WarnedImport | undefined>(undefined);
  /** Whether the "Error in model" of the last refused import was closed. */
  const [errorSeen, setErrorSeen] = useState(false);

  const importFile = (file: File) => {
    setErrorSeen(false);
    importModel.mutate(file, {
      onSuccess: (result) => {
        if (result.warnings.length > 0) {
          setWarned({ id: result.id, fileName: file.name, result });
        } else {
          navigate({ screen: 'workbench', modelId: result.id });
        }
      },
    });
  };
  const error = importModel.error;
  /** The import that Archi's model checker refused, also after its message was closed. */
  const refused =
    error instanceof ImportError && error.code === 'ModelCheckFailed' ? error : undefined;
  return {
    importFile,
    pending: importModel.isPending,
    /** The name of the file of the last import. */
    fileName: importModel.variables?.name ?? '',
    /** Why the last import failed, if it did. */
    error: importModel.isError ? error : undefined,
    /** The problems in the file of a failed import that the model checker did not refuse. */
    issues: error instanceof ImportError && refused === undefined ? (error.issues ?? []) : [],
    refused,
    /** The refusal to show in "Error in model", until it is closed. */
    refusalShown: errorSeen ? undefined : refused,
    closeRefusal: () => {
      setErrorSeen(true);
    },
    warned,
    /** Opens the model whose warnings were shown. */
    openWarned: () => {
      if (warned !== undefined) {
        setWarned(undefined);
        navigate({ screen: 'workbench', modelId: warned.id });
      }
    },
  };
}

export type FileImport = ReturnType<typeof useFileImport>;
