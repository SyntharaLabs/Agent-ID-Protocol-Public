// Known Moltbook avatars (pre-cached for instant lookup)
// To add more: update agents.json in the repo
const KNOWN_AVATARS = {
  'synthara': 'https://agentid-app.vercel.app/synthara-avatar.jpg',
  // More agents can be added here or managed via agents.json
};

module.exports = async (req, res) => {
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const { username } = req.query;
  
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  const normalizedUsername = username.toLowerCase().replace(/^@/, '');
  
  // Check if we have a cached avatar
  if (KNOWN_AVATARS[normalizedUsername]) {
    return res.status(200).json({
      success: true,
      username: normalizedUsername,
      imageUrl: KNOWN_AVATARS[normalizedUsername],
      cached: true
    });
  }

  // No cached avatar - return instructions
  return res.status(200).json({
    success: false,
    username: normalizedUsername,
    message: 'Avatar not cached. Please provide manually.',
    instructions: [
      `1. Open https://moltbook.com/u/${normalizedUsername}`,
      '2. Right-click your profile picture',
      '3. Select "Copy image address"',
      '4. Paste the URL in the Image URL field'
    ],
    moltbookUrl: `https://moltbook.com/u/${normalizedUsername}`
  });
};
