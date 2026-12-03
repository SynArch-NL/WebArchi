// The limits of an XML document that a user uploads.
//
// A model file from Archi nests a few levels: the model, its folders and their sub-folders, a
// view, its objects with the objects inside them, and their connections and bendpoints. Archi
// itself, which reads a trusted local file, sets no limit. WebArchi reads uploads, and the cost of
// reading one grows with the square of its nesting depth: the XML parser looks through every open
// element for the namespace of a name without a prefix, which every element of a model file is.
// A hundred thousand nested elements, some kilobytes as an archive, kept the reader busy for most
// of a minute, and a deeper file for longer (issue #290). So a document is refused at a fixed depth, before the walks over the model that
// follow, which recurse as deep as the model nests.

/**
 * The deepest nesting of elements that a read XML document may have, the root element being 1.
 * It is libxml2's own default limit, which already holds for an exchange file through the
 * validation against the XSDs; a model of Archi stays far below it.
 */
export const MAX_XML_DEPTH = 256;
