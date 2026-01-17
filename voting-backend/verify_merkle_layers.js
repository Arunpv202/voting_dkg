const { MerkleTree } = require('merkletreejs');
const SHA256 = require('crypto-js/sha256');

const leaves = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(x => SHA256(x));
const tree = new MerkleTree(leaves, SHA256);

const layers = tree.getHexLayers();
console.log("Total Layers:", layers.length);
layers.forEach((layer, i) => {
    console.log(`Layer ${i} count: ${layer.length}`);
    // Print last element of the layer to see if it matches the previous layer's odd element or a hash of it
    console.log(`Layer ${i} last element: ${layer[layer.length - 1]}`);
});
console.log("Root:", tree.getHexRoot());
