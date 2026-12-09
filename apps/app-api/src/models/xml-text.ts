// The check of XML 1.0 characters, shared by the editor and the importers; it lives beside the
// mapping, which asks it of every text of a whole model that it stores (issue #445).
export { firstNonXmlCharacter, isXmlCharacter } from '@webarchi/model-rdf';
