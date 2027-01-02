/**
 * What an operation of the editor asks of what is stored about an object that it refers to by a path
 * or an ID: an image and a specialization of the model, and an installed viewpoint. More than one
 * part asks it.
 *
 * Archi source (Archi's own code, MIT): `SetProfileCommand` (`canExecute`: a specialization of
 * exactly the concept's class).
 */

import { imageIri, resourceIri } from '@webarchi/model-rdf';

import type { HealthyDataClient } from '../../healthydata/client.ts';
import { valueOf } from '../../healthydata/stored-triples.ts';
import { classOf } from '../deletion.ts';
import { predicateOf } from '../mapping.ts';
import { OperationError } from './errors.ts';
import { isImageResource } from './stored-images.ts';

/** Refuses an image path that the model holds no image for (ADR-0007). */
export async function checkImage(
  client: HealthyDataClient,
  model: string,
  path: string,
): Promise<void> {
  const triples = await client.triplesOfSubject(imageIri(model, path));
  if (!isImageResource(triples)) {
    throw new OperationError('ObjectNotFound', `The model has no image ${path}`);
  }
}

/**
 * Checks that a profile is a specialization of the class (SetProfileCommand.canExecute), and
 * answers its name.
 */
export async function checkProfile(
  client: HealthyDataClient,
  model: string,
  profileId: string,
  className: string,
  /**
   * A specialization given back as it was stored: also one that is no specialization, which an
   * imported model may hold (Archi's model checker asks only its concept type; issue #386).
   */
  restore = false,
): Promise<string> {
  const own = await client.triplesOfSubject(resourceIri(model, 'profile', profileId));
  if (classOf(own)?.[0] !== 'Profile') {
    throw new OperationError('ObjectNotFound', `The model has no profile ${profileId}`);
  }
  const value = (feature: string) => valueOf(own, predicateOf(feature));
  if (!restore && value('Profile.specialization') === 'false') {
    throw new OperationError('NotApplicable', `The profile ${profileId} is no specialization`);
  }
  const conceptType = value('Profile.conceptType');
  if (conceptType !== className) {
    throw new OperationError(
      'NotApplicable',
      `The profile ${profileId} specializes ${conceptType ?? 'no type'}, not ${className}`,
    );
  }
  return value('Nameable.name') ?? '';
}

/** Refuses a viewpoint that is not installed (ADR-0006); an empty one is none. */
export async function checkViewpoint(
  viewpoints: () => Promise<readonly string[]>,
  viewpoint: string,
): Promise<void> {
  if (viewpoint !== '' && !(await viewpoints()).includes(viewpoint)) {
    throw new OperationError('UnknownViewpoint', `No viewpoint ${viewpoint} is installed`);
  }
}
