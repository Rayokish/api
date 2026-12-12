'use strict';

const { createYouTubeRegistry } = require('./download/youtube');
const { createTikTokRegistry } = require('./download/tiktok');
const { createTwitterRegistry } = require('./download/twitter');
const { createRedditRegistry } = require('./download/reddit');
const { createPinterestRegistry } = require('./download/pinterest');
const {
  createInstagramRegistry,
  createFacebookRegistry,
  createThreadsRegistry,
} = require('./download/social');
const { EFFECTS, createEphotoRegistry } = require('./ephoto');

const registries = {
  youtube: createYouTubeRegistry(),
  tiktok: createTikTokRegistry(),
  twitter: createTwitterRegistry(),
  reddit: createRedditRegistry(),
  pinterest: createPinterestRegistry(),
  instagram: createInstagramRegistry(),
  facebook: createFacebookRegistry(),
  threads: createThreadsRegistry(),
};

const ephotoRegistries = Object.fromEntries(
  Object.keys(EFFECTS).map((key) => [`ephoto:${key}`, createEphotoRegistry(key)])
);

function getRegistry(platform) {
  return registries[platform] || ephotoRegistries[platform] || null;
}

function allRegistries() {
  return [...Object.values(registries), ...Object.values(ephotoRegistries)];
}

module.exports = { registries, ephotoRegistries, getRegistry, allRegistries };
