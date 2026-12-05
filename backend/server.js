const express = require('express');

const app = express();
const port = process.env.PORT || 3001;

app.get('/', (req, res) => {
    res.send('RoomWatch API is running!');
});

app.listen(port, () => {
    console.log(`RoomWatch API is running on http://localhost:${port}`);
});
