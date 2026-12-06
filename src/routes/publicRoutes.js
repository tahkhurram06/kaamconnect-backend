const express = require('express');
const router = express.Router();
const { getPublicServices } = require('../controllers/publicController');
const { getPublicSettings } = require('../controllers/publicController');

router.get('/services', getPublicServices);
router.get('/settings', getPublicSettings);
module.exports = router;