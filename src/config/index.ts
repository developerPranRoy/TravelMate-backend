import dotenv from 'dotenv';
dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || '5000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:3000',
  jwt: {
    secret: process.env.JWT_ACCESS_SECRET || 'fallback-secret',
    expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '7d',
  },
  duffel: {
    apiKey: process.env.DUFFEL_API_KEY || '',
    baseUrl: process.env.DUFFEL_API_URL || 'https://api.duffel.com',
    version: process.env.DUFFEL_API_VERSION || 'v2',
  },
};
