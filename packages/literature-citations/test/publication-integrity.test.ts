import { describe, expect, it } from 'vitest'
import {
  mergePublicationIntegrity,
  publicationIntegrityFromCrossref,
  publicationIntegrityFromOpenAlex,
  publicationIntegrityFromPubmed,
  publicationIntegrityFromRis,
  readPublicationIntegrity,
  writePublicationIntegrity
} from '../src/publication-integrity.js'

describe('publication integrity parsing', () => {
  it('reads PubMed retraction, expression of concern, and erratum-in notices', () => {
    expect(
      publicationIntegrityFromPubmed({
        publicationTypes: ['Journal Article', 'Retracted Publication']
      })
    ).toEqual({ status: 'retracted' })
    expect(publicationIntegrityFromPubmed({ publicationTypes: ['Expression of Concern'] })).toEqual(
      { status: 'expression-of-concern' }
    )
    expect(
      publicationIntegrityFromPubmed({
        publicationTypes: ['Journal Article'],
        fields: { EIN: ['10.1000/erratum'] }
      })
    ).toEqual({ status: 'corrected', noticeDoi: '10.1000/erratum' })
  })

  it('does not treat a retraction or erratum notice as the updated paper', () => {
    expect(
      publicationIntegrityFromPubmed({ publicationTypes: ['Retraction of Publication'] })
    ).toBeUndefined()
    expect(
      publicationIntegrityFromPubmed({ publicationTypes: ['Published Erratum'] })
    ).toBeUndefined()
    expect(
      publicationIntegrityFromCrossref({
        'update-to': [{ DOI: '10.1000/original', type: 'retraction' }]
      })
    ).toBeUndefined()
  })

  it('reads Crossref updated-by, OpenAlex is_retracted, and RIS notes', () => {
    expect(
      publicationIntegrityFromCrossref({
        'updated-by': [
          {
            DOI: '10.1000/notice',
            type: 'retraction',
            updated: { 'date-parts': [[2024, 5, 1]] }
          }
        ]
      })
    ).toEqual({ status: 'retracted', noticeDoi: '10.1000/notice', noticeDate: '2024-05-01' })
    expect(publicationIntegrityFromOpenAlex({ is_retracted: true })).toEqual({
      status: 'retracted'
    })
    expect(publicationIntegrityFromOpenAlex({ is_retracted: false })).toBeUndefined()
    expect(publicationIntegrityFromRis('TY  - JOUR\nN1  - Retracted publication\nER  -')).toEqual({
      status: 'retracted'
    })
  })

  it('persists the strongest status on typeFields', () => {
    const corrected = writePublicationIntegrity({}, { status: 'corrected', noticeDoi: '10.1/c' })
    const merged = mergePublicationIntegrity(corrected, {
      status: 'retracted',
      noticeDoi: '10.1/r'
    })
    expect(readPublicationIntegrity(merged)).toEqual({
      status: 'retracted',
      noticeDoi: '10.1/r'
    })
    expect(readPublicationIntegrity({})).toBeUndefined()
  })
})
