/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/typing_tug.json`.
 */
export type TypingTug = {
  "address": "Ho4rMhBLzgX1ZgJxsk1E2cfoHLqPEhcor3qUkeBQemoo",
  "metadata": {
    "name": "typingTug",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Staked typing tug-of-war on MagicBlock Ephemeral Rollups"
  },
  "instructions": [
    {
      "name": "abortUnstarted",
      "docs": [
        "ER. Permissionless escape hatch: a delegated room that was never started is",
        "ended as a draw so `finalize` can refund everyone."
      ],
      "discriminator": [
        247,
        87,
        97,
        98,
        192,
        122,
        185,
        145
      ],
      "accounts": [
        {
          "name": "payer",
          "signer": true
        },
        {
          "name": "room",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  111,
                  111,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "room.creator",
                "account": "room"
              },
              {
                "kind": "account",
                "path": "room.roomId",
                "account": "room"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "appendWords",
      "docs": [
        "Append words in chunks (each 1-8 lowercase ASCII letters, NUL padded)."
      ],
      "discriminator": [
        148,
        1,
        100,
        130,
        85,
        227,
        160,
        224
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true
        },
        {
          "name": "wordList",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  119,
                  111,
                  114,
                  100,
                  115
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "words",
          "type": {
            "vec": {
              "array": [
                "u8",
                8
              ]
            }
          }
        }
      ]
    },
    {
      "name": "consumeWords",
      "docs": [
        "ER. VRF callback (scoped identity enforced by `#[vrf_callback]`). Applies only",
        "to the current request; late or duplicate fulfillments are ignored."
      ],
      "discriminator": [
        73,
        4,
        127,
        163,
        75,
        146,
        28,
        3
      ],
      "accounts": [
        {
          "name": "vrfProgramIdentity",
          "docs": [
            "Scoped VRF identity PDA, bound to this program. Its presence as a signer proves",
            "the callback was issued by the VRF program for this program."
          ],
          "signer": true,
          "address": "HxiWc3ToXMzic6rQCgxvToieBtDhxejafYjpnuxhvHY6"
        },
        {
          "name": "room",
          "writable": true
        },
        {
          "name": "wordList",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  119,
                  111,
                  114,
                  100,
                  115
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "randomness",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "requestId",
          "type": "u64"
        }
      ]
    },
    {
      "name": "createRoom",
      "discriminator": [
        130,
        166,
        32,
        2,
        247,
        120,
        178,
        53
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true
        },
        {
          "name": "room",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  111,
                  111,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "creator"
              },
              {
                "kind": "arg",
                "path": "roomId"
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "room"
              }
            ]
          }
        },
        {
          "name": "profile",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  102,
                  105,
                  108,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "creator"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "roomId",
          "type": "u64"
        },
        {
          "name": "teamSize",
          "type": "u8"
        },
        {
          "name": "durationSecs",
          "type": "u16"
        },
        {
          "name": "stake",
          "type": "u64"
        }
      ]
    },
    {
      "name": "delegateRoom",
      "docs": [
        "Base layer. Locks the escrow and delegates the full room to the ER.",
        "Pass `validator` to pin a region (pick the one closest to the players)."
      ],
      "discriminator": [
        39,
        6,
        122,
        70,
        65,
        76,
        166,
        26
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "bufferRoom",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  117,
                  102,
                  102,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "room"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                249,
                136,
                15,
                246,
                122,
                140,
                224,
                56,
                169,
                107,
                10,
                73,
                110,
                198,
                4,
                14,
                41,
                238,
                174,
                36,
                245,
                131,
                232,
                52,
                151,
                42,
                201,
                0,
                235,
                218,
                79,
                2
              ]
            }
          }
        },
        {
          "name": "delegationRecordRoom",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "room"
              }
            ],
            "program": {
              "kind": "account",
              "path": "delegationProgram"
            }
          }
        },
        {
          "name": "delegationMetadataRoom",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  105,
                  111,
                  110,
                  45,
                  109,
                  101,
                  116,
                  97,
                  100,
                  97,
                  116,
                  97
                ]
              },
              {
                "kind": "account",
                "path": "room"
              }
            ],
            "program": {
              "kind": "account",
              "path": "delegationProgram"
            }
          }
        },
        {
          "name": "room",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  111,
                  111,
                  109
                ]
              },
              {
                "kind": "arg",
                "path": "creator"
              },
              {
                "kind": "arg",
                "path": "roomId"
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "room"
              }
            ]
          }
        },
        {
          "name": "validator",
          "optional": true
        },
        {
          "name": "ownerProgram",
          "address": "Ho4rMhBLzgX1ZgJxsk1E2cfoHLqPEhcor3qUkeBQemoo"
        },
        {
          "name": "delegationProgram",
          "address": "DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "creator",
          "type": "pubkey"
        },
        {
          "name": "roomId",
          "type": "u64"
        }
      ]
    },
    {
      "name": "finalize",
      "docs": [
        "ER. Permissionless once the match is finished. Cancels the crank, then",
        "commits and undelegates the room. For 1v1 it also schedules the post-commit",
        "`settle_action` that pays out on base automatically. Team rooms (and any",
        "1v1 whose action was dropped) settle with `settle_direct`."
      ],
      "discriminator": [
        171,
        61,
        218,
        56,
        127,
        115,
        12,
        217
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "room",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  111,
                  111,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "room.creator",
                "account": "room"
              },
              {
                "kind": "account",
                "path": "room.roomId",
                "account": "room"
              }
            ]
          }
        },
        {
          "name": "crank",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "address": "MagicVau1t999999999999999999999999999999999"
        },
        {
          "name": "hydraProgram",
          "address": "eHyd5BU8QffvHi4GnXwxrK4WpS7pM2x9UGKHBWii7mf"
        },
        {
          "name": "programId",
          "address": "Ho4rMhBLzgX1ZgJxsk1E2cfoHLqPEhcor3qUkeBQemoo"
        },
        {
          "name": "magicProgram",
          "address": "Magic11111111111111111111111111111111111111"
        },
        {
          "name": "magicContext",
          "writable": true,
          "address": "MagicContext1111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "initConfig",
      "discriminator": [
        23,
        235,
        115,
        232,
        168,
        96,
        1,
        231
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "stakeMint",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "initWordList",
      "discriminator": [
        48,
        216,
        171,
        96,
        27,
        17,
        215,
        25
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "wordList",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  119,
                  111,
                  114,
                  100,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "joinRoom",
      "discriminator": [
        95,
        232,
        188,
        81,
        124,
        130,
        78,
        139
      ],
      "accounts": [
        {
          "name": "player",
          "writable": true,
          "signer": true
        },
        {
          "name": "room",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  111,
                  111,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "room.creator",
                "account": "room"
              },
              {
                "kind": "account",
                "path": "room.roomId",
                "account": "room"
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "room"
              }
            ]
          }
        },
        {
          "name": "profile",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  102,
                  105,
                  108,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "player"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "processUndelegation",
      "discriminator": [
        196,
        28,
        41,
        206,
        48,
        37,
        51,
        167
      ],
      "accounts": [
        {
          "name": "baseAccount",
          "writable": true
        },
        {
          "name": "buffer",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  110,
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  101,
                  45,
                  98,
                  117,
                  102,
                  102,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "baseAccount"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                181,
                183,
                0,
                225,
                242,
                87,
                58,
                192,
                204,
                6,
                34,
                1,
                52,
                74,
                207,
                151,
                184,
                53,
                6,
                235,
                140,
                229,
                25,
                152,
                204,
                98,
                126,
                24,
                147,
                128,
                167,
                62
              ]
            }
          }
        },
        {
          "name": "payer",
          "writable": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "accountSeeds",
          "type": {
            "vec": "bytes"
          }
        }
      ]
    },
    {
      "name": "refundUnfilled",
      "docs": [
        "Permissionless. Refunds every depositor when the room did not fill in time,",
        "or filled but was never delegated. `remaining_accounts`: each joined player's",
        "wallet (writable), in slot order."
      ],
      "discriminator": [
        87,
        167,
        155,
        124,
        7,
        30,
        152,
        201
      ],
      "accounts": [
        {
          "name": "room",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  111,
                  111,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "room.creator",
                "account": "room"
              },
              {
                "kind": "account",
                "path": "room.roomId",
                "account": "room"
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "room"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "requestWords",
      "docs": [
        "ER. Any signer pays (the ephemeral VRF queue is fee-exempt). A no-op unless",
        "the room needs words or the previous request is stale; a stale request is",
        "superseded so a late callback for it is ignored."
      ],
      "discriminator": [
        71,
        145,
        191,
        112,
        141,
        13,
        200,
        254
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "room",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  111,
                  111,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "room.creator",
                "account": "room"
              },
              {
                "kind": "account",
                "path": "room.roomId",
                "account": "room"
              }
            ]
          }
        },
        {
          "name": "wordList",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  119,
                  111,
                  114,
                  100,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "oracleQueue",
          "writable": true
        },
        {
          "name": "programIdentity",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  105,
                  100,
                  101,
                  110,
                  116,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "vrfProgram",
          "address": "Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz"
        },
        {
          "name": "slotHashes",
          "address": "SysvarS1otHashes111111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "sealWordList",
      "discriminator": [
        153,
        60,
        60,
        190,
        131,
        124,
        221,
        200
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true
        },
        {
          "name": "wordList",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  119,
                  111,
                  114,
                  100,
                  115
                ]
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "settleAction",
      "docs": [
        "Base. Post-commit Magic Action (1v1). Only the delegation program can sign",
        "`escrow`, and `escrow_auth` must be this room's PDA."
      ],
      "discriminator": [
        10,
        58,
        136,
        98,
        207,
        113,
        239,
        90
      ],
      "accounts": [
        {
          "name": "room"
        },
        {
          "name": "escrowState",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "room"
              }
            ]
          }
        },
        {
          "name": "playerA",
          "writable": true
        },
        {
          "name": "playerB",
          "writable": true
        },
        {
          "name": "profileA",
          "writable": true
        },
        {
          "name": "profileB",
          "writable": true
        },
        {
          "name": "sourceProgram",
          "address": "Ho4rMhBLzgX1ZgJxsk1E2cfoHLqPEhcor3qUkeBQemoo"
        },
        {
          "name": "escrowAuth",
          "docs": [
            "room can drive the payout."
          ]
        },
        {
          "name": "escrow",
          "docs": [
            "the call arrived through the real post-commit path."
          ],
          "signer": true
        }
      ],
      "args": []
    },
    {
      "name": "settleDirect",
      "docs": [
        "Base. Permissionless reconciliation / team settlement, once the room is back",
        "on base (undelegated) with a final outcome. `remaining_accounts`: every",
        "player's wallet in slot order, then every player's profile in slot order."
      ],
      "discriminator": [
        66,
        190,
        79,
        136,
        59,
        160,
        12,
        234
      ],
      "accounts": [
        {
          "name": "room"
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "room"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "startMatch",
      "docs": [
        "ER. Any signer. Starts the clock and the Hydra crank; the client sends",
        "`request_words` in the same transaction."
      ],
      "discriminator": [
        100,
        246,
        223,
        181,
        176,
        101,
        255,
        19
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "room",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  111,
                  111,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "room.creator",
                "account": "room"
              },
              {
                "kind": "account",
                "path": "room.roomId",
                "account": "room"
              }
            ]
          }
        },
        {
          "name": "crank",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "address": "MagicVau1t999999999999999999999999999999999"
        },
        {
          "name": "magicProgram",
          "address": "Magic11111111111111111111111111111111111111"
        },
        {
          "name": "hydraProgram",
          "address": "eHyd5BU8QffvHi4GnXwxrK4WpS7pM2x9UGKHBWii7mf"
        }
      ],
      "args": []
    },
    {
      "name": "submitWord",
      "docs": [
        "ER. Signed by the player's wallet or by their session key (SessionTokenV2).",
        "The client auto-submits when the typed text equals the word, and on each",
        "Enter/space so keystroke counters and activity stay current."
      ],
      "discriminator": [
        51,
        122,
        39,
        86,
        66,
        182,
        38,
        182
      ],
      "accounts": [
        {
          "name": "signer",
          "docs": [
            "Player wallet or their session key."
          ],
          "signer": true
        },
        {
          "name": "room",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  111,
                  111,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "room.creator",
                "account": "room"
              },
              {
                "kind": "account",
                "path": "room.roomId",
                "account": "room"
              }
            ]
          }
        },
        {
          "name": "sessionToken",
          "optional": true
        }
      ],
      "args": [
        {
          "name": "slot",
          "type": "u8"
        },
        {
          "name": "round",
          "type": "u32"
        },
        {
          "name": "typed",
          "type": {
            "array": [
              "u8",
              8
            ]
          }
        },
        {
          "name": "typedLen",
          "type": "u8"
        },
        {
          "name": "keysTotal",
          "type": "u32"
        },
        {
          "name": "keysWrong",
          "type": "u32"
        }
      ]
    },
    {
      "name": "tick",
      "docs": [
        "ER. Scheduled by the room's Hydra crank only (`require_hydra_crank`, position 0)."
      ],
      "discriminator": [
        92,
        79,
        44,
        8,
        101,
        80,
        63,
        15
      ],
      "accounts": [
        {
          "name": "room",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  111,
                  111,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "room.creator",
                "account": "room"
              },
              {
                "kind": "account",
                "path": "room.roomId",
                "account": "room"
              }
            ]
          }
        },
        {
          "name": "instructionsSysvar",
          "address": "Sysvar1nstructions1111111111111111111111111"
        }
      ],
      "args": []
    }
  ],
  "accounts": [
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "escrow",
      "discriminator": [
        31,
        213,
        123,
        187,
        186,
        22,
        218,
        155
      ]
    },
    {
      "name": "profile",
      "discriminator": [
        184,
        101,
        165,
        188,
        95,
        63,
        127,
        188
      ]
    },
    {
      "name": "room",
      "discriminator": [
        156,
        199,
        67,
        27,
        222,
        23,
        185,
        94
      ]
    },
    {
      "name": "wordList",
      "discriminator": [
        108,
        228,
        235,
        236,
        118,
        9,
        171,
        166
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "badTeamSize",
      "msg": "Team size must be 1, 2, 3 or 5"
    },
    {
      "code": 6001,
      "name": "badDuration",
      "msg": "Match duration must be 60, 180 or 300 seconds"
    },
    {
      "code": 6002,
      "name": "badStake",
      "msg": "Stake must be > 0 and within the MVP cap"
    },
    {
      "code": 6003,
      "name": "wrongMint",
      "msg": "Stake mint is not the configured mint"
    },
    {
      "code": 6004,
      "name": "notOpen",
      "msg": "Room is not open for joining"
    },
    {
      "code": 6005,
      "name": "roomFull",
      "msg": "Room is full"
    },
    {
      "code": 6006,
      "name": "alreadyJoined",
      "msg": "Already joined this room"
    },
    {
      "code": 6007,
      "name": "fillWindowClosed",
      "msg": "Fill window has closed"
    },
    {
      "code": 6008,
      "name": "notReady",
      "msg": "Room is not ready"
    },
    {
      "code": 6009,
      "name": "refundTooEarly",
      "msg": "Refund not allowed yet"
    },
    {
      "code": 6010,
      "name": "notLive",
      "msg": "Match is not live"
    },
    {
      "code": 6011,
      "name": "matchOver",
      "msg": "Match time is over"
    },
    {
      "code": 6012,
      "name": "forfeited",
      "msg": "Player has forfeited"
    },
    {
      "code": 6013,
      "name": "laneTaken",
      "msg": "Lane already won this round"
    },
    {
      "code": 6014,
      "name": "notFinished",
      "msg": "Match is not finished"
    },
    {
      "code": 6015,
      "name": "unauthorized",
      "msg": "Signer is not this player or a valid session for them"
    },
    {
      "code": 6016,
      "name": "wordListLocked",
      "msg": "Word list is sealed or full"
    },
    {
      "code": 6017,
      "name": "wordListNotReady",
      "msg": "Word list is empty or not sealed"
    },
    {
      "code": 6018,
      "name": "badWord",
      "msg": "Invalid word (1-8 lowercase ASCII letters)"
    },
    {
      "code": 6019,
      "name": "badEscrowState",
      "msg": "Escrow is not in the expected state"
    },
    {
      "code": 6020,
      "name": "accountMismatch",
      "msg": "Accounts do not match the room's players"
    },
    {
      "code": 6021,
      "name": "roomNotSettleable",
      "msg": "Room account is not in a settleable state"
    },
    {
      "code": 6022,
      "name": "wrongCrank",
      "msg": "Crank account does not match"
    },
    {
      "code": 6023,
      "name": "overflow",
      "msg": "Arithmetic overflow"
    }
  ],
  "types": [
    {
      "name": "config",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "stakeMint",
            "docs": [
              "Unused since stakes moved to native SOL; kept so the existing account still decodes."
            ],
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "escrow",
      "docs": [
        "Never delegated. Holds the staked SOL itself (lamports above its rent reserve)."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "room",
            "type": "pubkey"
          },
          {
            "name": "stake",
            "type": "u64"
          },
          {
            "name": "state",
            "type": "u8"
          },
          {
            "name": "deposits",
            "type": "u8"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "profile",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "xp",
            "type": "u64"
          },
          {
            "name": "matches",
            "type": "u32"
          },
          {
            "name": "wins",
            "type": "u32"
          },
          {
            "name": "wordsWon",
            "type": "u32"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "room",
      "docs": [
        "Game state. Created on base, delegated to the ER for the match, committed back",
        "with the outcome. Kept well under the 10,240-byte commit limit."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "roomId",
            "type": "u64"
          },
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "stake",
            "docs": [
              "Lamports per seat."
            ],
            "type": "u64"
          },
          {
            "name": "teamSize",
            "type": "u8"
          },
          {
            "name": "durationSecs",
            "type": "u16"
          },
          {
            "name": "status",
            "type": "u8"
          },
          {
            "name": "players",
            "docs": [
              "Slot layout: team A = 0..team_size, team B = team_size..2*team_size.",
              "Lane i is players[i] vs players[team_size + i]."
            ],
            "type": {
              "array": [
                "pubkey",
                10
              ]
            }
          },
          {
            "name": "joined",
            "type": "u16"
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "fillDeadline",
            "type": "i64"
          },
          {
            "name": "readyAt",
            "type": "i64"
          },
          {
            "name": "startedAt",
            "type": "i64"
          },
          {
            "name": "endsAt",
            "type": "i64"
          },
          {
            "name": "rope",
            "docs": [
              "Negative = pulled toward team A, positive = toward team B."
            ],
            "type": "i8"
          },
          {
            "name": "ropeLine",
            "type": "i8"
          },
          {
            "name": "round",
            "type": "u32"
          },
          {
            "name": "wordState",
            "type": "u8"
          },
          {
            "name": "vrfRequestId",
            "type": "u64"
          },
          {
            "name": "wordRequestedAt",
            "type": "i64"
          },
          {
            "name": "roundStartedAt",
            "type": "i64"
          },
          {
            "name": "laneWords",
            "type": {
              "array": [
                {
                  "array": [
                    "u8",
                    8
                  ]
                },
                5
              ]
            }
          },
          {
            "name": "laneWinner",
            "docs": [
              "0 = undecided, 1 = team A, 2 = team B."
            ],
            "type": {
              "array": [
                "u8",
                5
              ]
            }
          },
          {
            "name": "wordsWon",
            "type": {
              "array": [
                "u16",
                10
              ]
            }
          },
          {
            "name": "keysTotal",
            "docs": [
              "Client-reported keystroke counters (cumulative). Only XP depends on them."
            ],
            "type": {
              "array": [
                "u32",
                10
              ]
            }
          },
          {
            "name": "keysWrong",
            "type": {
              "array": [
                "u32",
                10
              ]
            }
          },
          {
            "name": "lastActive",
            "type": {
              "array": [
                "i64",
                10
              ]
            }
          },
          {
            "name": "forfeited",
            "type": "u16"
          },
          {
            "name": "xp",
            "type": {
              "array": [
                "u32",
                10
              ]
            }
          },
          {
            "name": "outcome",
            "type": "u8"
          },
          {
            "name": "crank",
            "type": "pubkey"
          },
          {
            "name": "crankSeed",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "sessionTokenV2",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "targetProgram",
            "type": "pubkey"
          },
          {
            "name": "sessionSigner",
            "type": "pubkey"
          },
          {
            "name": "feePayer",
            "type": "pubkey"
          },
          {
            "name": "validUntil",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "wordList",
      "docs": [
        "~1,000 words of at most 8 ASCII letters, NUL padded. Lives on base and is never",
        "delegated: the ER clones it read-only for the VRF callback."
      ],
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "count",
            "type": "u16"
          },
          {
            "name": "sealed",
            "type": "u8"
          },
          {
            "name": "pad",
            "type": {
              "array": [
                "u8",
                5
              ]
            }
          },
          {
            "name": "words",
            "type": {
              "array": [
                {
                  "array": [
                    "u8",
                    8
                  ]
                },
                1000
              ]
            }
          }
        ]
      }
    }
  ]
};
