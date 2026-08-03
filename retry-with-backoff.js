/**
 * Retry with exponential backoff and jitter
 * @param {Function} fn - Async function to retry
 * @param {Object} options - Configuration
 * @param {number} options.retries - Max retry attempts (default: 3)
 * @param {number} options.baseDelay - Initial delay in ms (default: 1000)
 * @param {number} options.maxDelay - Max delay cap in ms (default: 30000)
 * @param {boolean} options.jitter - Add random jitter (default: true)
 * @param {number[]} options.retryableStatusCodes - HTTP codes to retry (default: [500, 502, 503, 504])
 */
export async function retry(fn, options = {}) {
  const {
    retries = 3,
    baseDelay = 1000,
    maxDelay = 30000,
    jitter = true,
    retryableStatusCodes = [500, 502, 503, 504],
  } = options;

  let lastError;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const result = await fn(attempt);
      return result;
    } catch (error) {
      lastError = error;

      if (attempt === retries) break;

      // Don't retry client errors (4xx)
      if (error.response?.status && !retryableStatusCodes.includes(error.response.status)) {
        throw error;
      }

      const delay = calculateDelay({ attempt, baseDelay, maxDelay, jitter });
      console.log(`Attempt ${attempt + 1}/${retries} failed. Retrying in ${delay}ms...`);
      await sleep(delay);
    }
  }

  throw lastError;
}

function calculateDelay({ attempt, baseDelay, maxDelay, jitter }) {
  const exponential = Math.min(baseDelay * Math.pow(2, attempt), maxDelay);
  if (!jitter) return exponential;

  // Full jitter: random value between 0 and max delay
  return Math.random() * exponential;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Usage example
async function main() {
  const result = await retry(async (attempt) => {
    const response = await fetch('https://api.example.com/data');
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.response = { status: response.status };
      throw error;
    }
    return response.json();
  }, {
    retries: 5,
    baseDelay: 500,
    maxDelay: 10000,
    jitter: true,
  });

  console.log('Success:', result);
}

main().catch(err => console.error('Failed:', err));
