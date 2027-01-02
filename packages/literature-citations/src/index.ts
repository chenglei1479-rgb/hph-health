export { LiteratureCitationFormatter } from './citation-formatter.js'
export type {
  CitationReference,
  CitationOutputFormat,
  ParsedCitationRecords
} from './citation-formatter.js'
export { LiteratureCitationStyleLibrary } from './citation-style-library.js'
export { CitationStyleError } from './errors.js'
export {
  mergePublicationIntegrity,
  publicationIntegrityFromCrossref,
  publicationIntegrityFromOpenAlex,
  publicationIntegrityFromPubmed,
  publicationIntegrityFromRis,
  publicationIntegrityFromSource,
  readPublicationIntegrity,
  writePublicationIntegrity
} from './publication-integrity.js'
