/**
 * Calculate the cosine similarity between two vectors.
 * Returns a value between -1 and 1, where 1 = identical.
 * @param {number[]} vecA - First embedding vector
 * @param {number[]} vecB - Second embedding vector
 * @returns {number} Cosine similarity score
 */
function cosineSimilarity(vecA, vecB) {
  if (vecA.length !== vecB.length) {
    throw new Error('Vectors must be the same length');
  }

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  if (denominator === 0) return 0;

  return dotProduct / denominator;
}

/**
 * Extract all valid embedding vectors (primary + angleEmbeddings) for a person.
 */
function getPersonEmbeddings(person, expectedLength = 128) {
  const vectors = [];

  if (Array.isArray(person?.embeddings)) {
    if (person.embeddings.length === expectedLength && typeof person.embeddings[0] === 'number') {
      vectors.push(person.embeddings);
    } else if (Array.isArray(person.embeddings[0])) {
      for (const vec of person.embeddings) {
        if (Array.isArray(vec) && vec.length === expectedLength) {
          vectors.push(vec);
        }
      }
    }
  }

  if (Array.isArray(person?.angleEmbeddings)) {
    for (const vec of person.angleEmbeddings) {
      if (Array.isArray(vec) && vec.length === expectedLength) {
        vectors.push(vec);
      }
    }
  }

  return vectors;
}

/**
 * Find the best match from an array of stored people (supporting multi-angle embeddings).
 * @param {number[]} inputEmbedding - The face embedding to match
 * @param {Array} people - Array of Person documents
 * @param {number} threshold - Minimum similarity to consider a match (default: 0.6)
 * @returns {{ match: object|null, similarity: number }}
 */
function findBestMatch(inputEmbedding, people, threshold = 0.6) {
  let bestMatch = null;
  let bestSimilarity = -1;

  for (const person of people) {
    const candidateVectors = getPersonEmbeddings(person, inputEmbedding.length);
    if (candidateVectors.length === 0) continue;

    let personBest = -1;
    for (const vec of candidateVectors) {
      const similarity = cosineSimilarity(inputEmbedding, vec);
      if (similarity > personBest) {
        personBest = similarity;
      }
    }

    if (personBest > bestSimilarity) {
      bestSimilarity = personBest;
      bestMatch = person;
    }
  }

  if (bestSimilarity >= threshold) {
    return { match: bestMatch, similarity: bestSimilarity };
  }

  return { match: null, similarity: bestSimilarity };
}

module.exports = { cosineSimilarity, findBestMatch, getPersonEmbeddings };
