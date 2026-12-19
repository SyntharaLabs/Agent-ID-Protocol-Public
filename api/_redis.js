/**
 * Shared Redis client for AgentID
 * Persistent storage for agent registrations
 */

const Redis = require('ioredis');

let redis = null;

function getRedis() {
  if (!redis) {
    const url = process.env.REDIS_URL;
    if (!url) {
      console.error('REDIS_URL not configured');
      return null;
    }
    redis = new Redis(url, {
      maxRetriesPerRequest: 3,
      retryDelayOnFailover: 100,
      lazyConnect: true
    });
  }
  return redis;
}

// Agent storage functions
const AGENTS_KEY = 'agentid:agents';

async function getAgent(wallet) {
  const client = getRedis();
  if (!client) return null;
  
  try {
    const data = await client.hget(AGENTS_KEY, wallet);
    return data ? JSON.parse(data) : null;
  } catch (err) {
    console.error('Redis get error:', err);
    return null;
  }
}

async function setAgent(wallet, agentData) {
  const client = getRedis();
  if (!client) return false;
  
  try {
    await client.hset(AGENTS_KEY, wallet, JSON.stringify(agentData));
    return true;
  } catch (err) {
    console.error('Redis set error:', err);
    return false;
  }
}

async function hasAgent(wallet) {
  const client = getRedis();
  if (!client) return false;
  
  try {
    return await client.hexists(AGENTS_KEY, wallet);
  } catch (err) {
    console.error('Redis exists error:', err);
    return false;
  }
}

async function getAllAgents() {
  const client = getRedis();
  if (!client) return {};
  
  try {
    const data = await client.hgetall(AGENTS_KEY);
    const agents = {};
    for (const [wallet, json] of Object.entries(data)) {
      agents[wallet] = JSON.parse(json);
    }
    return agents;
  } catch (err) {
    console.error('Redis getall error:', err);
    return {};
  }
}

module.exports = { getRedis, getAgent, setAgent, hasAgent, getAllAgents };
