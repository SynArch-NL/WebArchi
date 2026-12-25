# 0021. A model that a request names outside its path

- Status: Accepted
- Date: 2026-12-03

## Context

Every route declares what it needs in its schema, and one hook enforces it for the model in the request's path, or for `body.modelId` where the declaration says so ([ADR-0016](0016-end-user-authentication-and-https.md)). An operation can name a second model in its body: the snapshot of a `paste` names the model it was copied from ([ADR-0014](0014-operations-api.md)), and a paste into another model read the images at the snapshot's paths from that model. Nothing authorised that second model, so a signed-in user without a grant on a model could read an image of it, given its path, by a paste into a model of their own (issue #289, a finding of the quality review 2026-12).

The declaration of a route cannot carry the requirement: it holds per route, and the second model is named by one operation of the operations route, also inside a compound.

The images are the one thing a paste reads of the other model. Everything else that is pasted, the objects, the connections, the concepts, and the specializations, comes with the snapshot, which the client holds since it copied.

## Options

1. **Refuse the paste** with `403 Forbidden` when the caller lacks the right on the model that the snapshot names.
2. **Leave the images out** for a caller without the right, as a paste already leaves out an image that the model copied from no longer holds.
3. **Carry the image bytes in the snapshot,** so that a paste reads no second model at all.

## Decision

**A model that a request names outside its path is authorised with the role its use needs, like the model in the path, before anything of it is read.**

For the paste this is option 2:

- The right is the role that a copy needs, the snapshot route's: `editor` on the model copied from (`COPY_SOURCE_ROLE`), by a grant and never by a level, as content is reached through a grant only.
- The editor asks the caller of the operation before every build of the change, also before the build that a retry after a collision makes, for each other model that the operation reads (`copySourcesOf`): the snapshot's model of a paste, by itself or in a compound, when the snapshot names an image.
- Without the right the images are left out and the paste is stored without them. The answer is the same for a model that is stored, one that is not, and a name that is no model ID, so it tells nothing about another model.
- A paste that names no image asks nothing: nothing of the other model is read for it.
- The builders of the editor have no right to another model unless it is handed to them, so a paste that nobody asked the caller for reads nothing.

Option 1 was built first and dropped in the review of the pull request. It refused pastes that read nothing of the other model, such as a copy without images after its model was deleted; any client could avoid it with a name that is no model ID, which had the images left out; and it blocked every paste of a copy that the web holds until the next copy. Option 3 changes the contract of the snapshot and multiplies its size by the images of every copy; it stays possible.

The choice between options 1 and 2 was the agent's, within the issue; the owner sees it with the pull request.

## Consequences

- A user whose paste lost its images is not told why (issue #335).
- A role that is taken away can still copy for the five seconds that a role is kept (ADR-0016), as it can still edit.
- A test lists every text in a request body of the contract whose name speaks of a model or a template, and fails for a new one until it is authorised. It goes by the names of properties, so it is a net and not a proof; a reviewer still asks of every new operation whether it names another model.
- The requirement is not in the route's declaration, so neither the reviewed access table, which holds one requirement per route (#322), nor the access matrix of the smoke suite, which follows that table, sees it; the smoke suite has a step of its own for it.
