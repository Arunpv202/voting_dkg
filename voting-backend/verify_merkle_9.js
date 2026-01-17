const { MerkleTree } = require('merkletreejs');
const SHA256 = require('crypto-js/sha256');

const leaves = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(x => SHA256(x));
const tree = new MerkleTree(leaves, SHA256);

console.log(tree.toString());
