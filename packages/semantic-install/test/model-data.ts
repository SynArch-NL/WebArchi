// A small model as OneDB stores it (ADR-0007), written by hand until packages/model-rdf maps
// real models: folders, a profile, concepts with a property and a feature, two views with every
// kind of diagram component, a bendpoint, metadata, and an image. It uses every predicate that has
// a shape, so the shape tests can break one thing at a time.

const M = 'https://synarch.nl/id/model/m1';

/** An `xsd:int` literal; plain Turtle numbers are `xsd:integer`. */
export function int(value: number): string {
  return `"${value}"^^xsd:int`;
}

export const VALID_MODEL = `
models:m1 a mdl:Model ; mdl:archiId "m1" ; rdfs:label "Insurer" ; mdl:purpose "Testing the shapes." .

m:metadata a mdl:Metadata ; mdl:model models:m1 ; mdl:container models:m1 .
<${M}/metadata/entry/0> a mdl:Property ; mdl:model models:m1 ; mdl:container m:metadata ;
    mdl:position ${int(0)} ; mdl:key "author" ; mdl:value "WebArchi" .

p:customer a mdl:Profile ; mdl:model models:m1 ; mdl:container models:m1 ; mdl:position ${int(0)} ;
    mdl:archiId "customer" ; rdfs:label "Customer" ; mdl:conceptType "BusinessActor" ;
    mdl:specialization false ; mdl:imagePath "images/customer.png" .
<${M}/image/images%2Fcustomer.png> a mdl:Image ; mdl:model models:m1 ;
    mdl:imagePath "images/customer.png" ; mdl:imageData "89504E470D0A1A0A"^^xsd:hexBinary .
<${M}/image/images%2Flogo.svg> a mdl:Image ; mdl:model models:m1 ;
    mdl:imagePath "images/logo.svg" ; mdl:imageSvg "<svg xmlns='http://www.w3.org/2000/svg'/>" .

f:business a mdl:Folder ; mdl:model models:m1 ; mdl:container models:m1 ; mdl:position ${int(0)} ;
    mdl:archiId "business" ; rdfs:label "Business" ; mdl:folderType mdl:FolderType-business .
f:customers a mdl:Folder ; mdl:model models:m1 ; mdl:container f:business ; mdl:position ${int(0)} ;
    mdl:archiId "customers" ; rdfs:label "Customers" ; dcterms:description "A user folder." .
f:relations a mdl:Folder ; mdl:model models:m1 ; mdl:container models:m1 ; mdl:position ${int(1)} ;
    mdl:archiId "relations" ; rdfs:label "Relations" ; mdl:folderType mdl:FolderType-relations .
f:views a mdl:Folder ; mdl:model models:m1 ; mdl:container models:m1 ; mdl:position ${int(2)} ;
    mdl:archiId "views" ; rdfs:label "Views" ; mdl:folderType mdl:FolderType-diagrams .

c:actor a am:BusinessActor ; mdl:model models:m1 ; mdl:archiId "actor" ;
    mdl:container f:customers ; mdl:position ${int(0)} ;
    rdfs:label "Customer" ; dcterms:description "A customer of the insurer." ; mdl:profile p:customer .
<${M}/concept/actor/property/0> a mdl:Property ; mdl:model models:m1 ;
    mdl:container c:actor ; mdl:position ${int(0)} ; mdl:key "segment" ; mdl:value "private" .
<${M}/concept/actor/property/1> a mdl:Property ; mdl:model models:m1 ;
    mdl:container c:actor ; mdl:position ${int(1)} ; mdl:key "segment" ; mdl:value "" .
<${M}/concept/actor/feature/0> a mdl:Feature ; mdl:model models:m1 ;
    mdl:container c:actor ; mdl:position ${int(0)} ; rdfs:label "imageSource" ; mdl:value "1" .
c:role a am:BusinessRole ; mdl:model models:m1 ; mdl:archiId "role" ;
    mdl:container f:business ; mdl:position ${int(1)} .
c:object a am:BusinessObject ; mdl:model models:m1 ; mdl:archiId "object" ;
    mdl:container f:business ; mdl:position ${int(2)} .
c:junction a am:Junction ; mdl:model models:m1 ; mdl:archiId "junction" ;
    mdl:container f:business ; mdl:position ${int(3)} ; am:junctionType am:JunctionType-or .

c:assignment a am:AssignmentRelationship ; mdl:model models:m1 ; mdl:archiId "assignment" ;
    mdl:container f:relations ; mdl:position ${int(0)} ; am:source c:actor ; am:target c:role .
c:access a am:AccessRelationship ; mdl:model models:m1 ; mdl:archiId "access" ;
    mdl:container f:relations ; mdl:position ${int(1)} ;
    am:source c:role ; am:target c:object ; am:accessType am:AccessType-read .
c:association a am:AssociationRelationship ; mdl:model models:m1 ; mdl:archiId "association" ;
    mdl:container f:relations ; mdl:position ${int(2)} ;
    am:source c:object ; am:target c:assignment ; am:directed true .
c:influence a am:InfluenceRelationship ; mdl:model models:m1 ; mdl:archiId "influence" ;
    mdl:container f:relations ; mdl:position ${int(3)} ;
    am:source c:junction ; am:target c:role ; am:strength "++" .

v:main a mdl:ArchimateDiagramModel ; mdl:model models:m1 ; mdl:container f:views ;
    mdl:position ${int(0)} ; mdl:archiId "main" ; rdfs:label "Main" ; dcterms:description "The main view." ;
    mdl:viewpoint "organization" ; mdl:connectionRouterType ${int(2)} .
d:actorFigure a mdl:DiagramModelArchimateObject ; mdl:model models:m1 ; mdl:container v:main ;
    mdl:position ${int(0)} ; mdl:archiId "actorFigure" ; mdl:archimateElement c:actor ;
    mdl:x ${int(12)} ; mdl:y ${int(24)} ; mdl:width ${int(120)} ; mdl:height ${int(55)} ;
    mdl:fillColor "#ffffb5" ; mdl:alpha ${int(200)} ; mdl:figure ${int(1)} ; mdl:font "1|Segoe UI|9.0|1|WINDOWS|1|" ;
    mdl:fontColor "#ff0000" ; mdl:lineWidth ${int(2)} ; mdl:lineColor "#5c5c5c" ;
    mdl:textAlignment ${int(1)} ; mdl:textPosition ${int(1)} ; mdl:imagePosition ${int(4)} ;
    mdl:imagePath "images/customer.png" .
d:roleFigure a mdl:DiagramModelArchimateObject ; mdl:model models:m1 ; mdl:container d:actorFigure ;
    mdl:position ${int(0)} ; mdl:archiId "roleFigure" ; mdl:archimateElement c:role .
d:assignmentLine a mdl:DiagramModelArchimateConnection ; mdl:model models:m1 ;
    mdl:container d:actorFigure ; mdl:position ${int(0)} ; mdl:archiId "assignmentLine" ;
    mdl:archimateRelationship c:assignment ; mdl:connectionSource d:actorFigure ;
    mdl:connectionTarget d:roleFigure ; mdl:targetPosition ${int(0)} ; mdl:textPosition ${int(0)} .
<${M}/component/assignmentLine/bendpoint/0> a mdl:DiagramModelBendpoint ; mdl:model models:m1 ;
    mdl:container d:assignmentLine ; mdl:position ${int(0)} ;
    mdl:startX ${int(5)} ; mdl:startY ${int(-5)} ; mdl:endX ${int(-20)} ; mdl:endY ${int(8)} .
d:note a mdl:DiagramModelNote ; mdl:model models:m1 ; mdl:container v:main ; mdl:position ${int(1)} ;
    mdl:archiId "note" ; mdl:content "A note" ; mdl:borderType ${int(1)} .
d:group a mdl:DiagramModelGroup ; mdl:model models:m1 ; mdl:container v:main ; mdl:position ${int(2)} ;
    mdl:archiId "group" ; rdfs:label "Group" .
d:noteLine a mdl:DiagramModelConnection ; mdl:model models:m1 ; mdl:container d:note ;
    mdl:position ${int(0)} ; mdl:archiId "noteLine" ; mdl:connectionSource d:note ;
    mdl:connectionTarget d:group ; mdl:targetPosition ${int(0)} ; mdl:connectionStyle ${int(1)} .
d:reference a mdl:DiagramModelReference ; mdl:model models:m1 ; mdl:container v:main ;
    mdl:position ${int(3)} ; mdl:archiId "reference" ; mdl:referencedModel v:sketch .
d:image a mdl:DiagramModelImage ; mdl:model models:m1 ; mdl:container v:main ; mdl:position ${int(4)} ;
    mdl:archiId "image" ; mdl:imagePath "images/customer.png" ; mdl:borderColor "#000000" .

v:sketch a mdl:SketchModel ; mdl:model models:m1 ; mdl:container f:views ; mdl:position ${int(1)} ;
    mdl:archiId "sketch" ; rdfs:label "Sketch" ; mdl:background ${int(0)} .
d:sticky a mdl:SketchModelSticky ; mdl:model models:m1 ; mdl:container v:sketch ;
    mdl:position ${int(0)} ; mdl:archiId "sticky" ; mdl:content "Idea" .
d:sketchActor a mdl:SketchModelActor ; mdl:model models:m1 ; mdl:container v:sketch ;
    mdl:position ${int(1)} ; mdl:archiId "sketchActor" ; rdfs:label "Someone" .
`;

/** Turtle that puts a concept in the folder `f:customers`, to append to its statement. */
export const IN_FOLDER = `mdl:container f:customers ; mdl:position ${int(9)}`;
