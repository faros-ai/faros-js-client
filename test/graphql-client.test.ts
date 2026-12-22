import fs from 'fs-extra';
import pino from 'pino';

import {Schema, SchemaLoader} from '../src';
import {
  batchIterator,
  GraphQLBackend,
  GraphQLClient,
  groupByKeys,
  mergeByPrimaryKey,
  serialize,
  strictPick,
  toLevels,
  toPostgresArrayLiteral,
  Upsert,
  UpsertBuffer,
} from '../src/graphql/client/graphql-client';
import {Operation, UpdateRecord} from '../src/graphql/client/types';

/*eslint max-len: ["error", { "code": 120 }]*/

describe('graphql-client', () => {
  test('basic batch mutation', () => {
    const json: any = [
      {
        mutation: {
          insert_vcs_Membership_one: {
            __args: {
              object: {
                vcs_User: {
                  data: {uid: 'ashnet16', source: 'GitHub', origin: 'myghsrc'},
                  on_conflict: {
                    constraint: {value: 'vcs_User_pkey'},
                    update_columns: [{value: 'uid'}, {value: 'source'}],
                  },
                },
                vcs_Organization: {
                  data: {uid: 'faros-ai', source: 'GitHub', origin: 'myghsrc'},
                  on_conflict: {
                    constraint: {value: 'vcs_Organization_pkey'},
                    update_columns: [{value: 'uid'}, {value: 'source'}],
                  },
                },
                origin: 'myghsrc',
              },
              on_conflict: {
                constraint: {value: 'vcs_Membership_pkey'},
                update_columns: [{value: 'origin'}, {value: 'refreshedAt'}],
              },
            },
            id: true,
          },
        },
      },
      {
        mutation: {
          insert_vcs_User_one: {
            __args: {
              object: {
                uid: 'betafood',
                type: {category: 'User', detail: 'user'},
                source: 'GitHub',
                origin: 'myghsrc',
              },
              on_conflict: {
                constraint: {value: 'vcs_User_pkey'},
                update_columns: [
                  {value: 'email'},
                  {value: 'name'},
                  {value: 'origin'},
                  {value: 'refreshedAt'},
                  {value: 'type'},
                  {value: 'url'},
                ],
              },
            },
            id: true,
          },
        },
      },
    ];
    expect(GraphQLClient.batchMutation(json)).toMatchSnapshot();
  });
  test('empty batch mutation', () => {
    expect(GraphQLClient.batchMutation([])).toBeUndefined();
  });
  test('no mutations', () => {
    const json: any = [
      {
        query: {
          insert_vcs_Membership_one: {
            __args: {
              object: {
                vcs_User: {
                  data: {uid: 'ashnet16', source: 'GitHub', origin: 'myghsrc'},
                  on_conflict: {
                    constraint: {value: 'vcs_User_pkey'},
                    update_columns: [{value: 'uid'}, {value: 'source'}],
                  },
                },
                vcs_Organization: {
                  data: {uid: 'faros-ai', source: 'GitHub', origin: 'myghsrc'},
                  on_conflict: {
                    constraint: {value: 'vcs_Organization_pkey'},
                    update_columns: [{value: 'uid'}, {value: 'source'}],
                  },
                },
                origin: 'myghsrc',
              },
              on_conflict: {
                constraint: {value: 'vcs_Membership_pkey'},
                update_columns: [{value: 'origin'}, {value: 'refreshedAt'}],
              },
            },
            id: true,
          },
        },
      },
      {
        query: {
          insert_vcs_User_one: {
            __args: {
              object: {
                uid: 'betafood',
                type: {category: 'User', detail: 'user'},
                source: 'GitHub',
                origin: 'myghsrc',
              },
              on_conflict: {
                constraint: {value: 'vcs_User_pkey'},
                update_columns: [
                  {value: 'email'},
                  {value: 'name'},
                  {value: 'origin'},
                  {value: 'refreshedAt'},
                  {value: 'type'},
                  {value: 'url'},
                ],
              },
            },
            id: true,
          },
        },
      },
    ];
    expect(GraphQLClient.batchMutation(json)).toBeUndefined();
  });
});

describe('graphql-client write batch upsert', () => {
  const schemaLoader = {
    async loadSchema(): Promise<Schema> {
      return await fs.readJson('test/resources/hasura-schema.json', {
        encoding: 'utf-8',
      });
    },
  };
  test('basic end-to-end', async () => {
    const res1 = JSON.parse(`
    {
      "data": {
      "insert_vcs_Organization": {
        "returning": [
          {
            "id": "t1|gql-e2e-v2|GitHub|faros-ai",
            "uid": "faros-ai",
            "source": "GitHub"
            }
          ]
        }
      }
    }`);
    const res2 = JSON.parse(`
    {
      "data": {
        "insert_vcs_Repository": {
          "returning": [
            {
              "id": "t1|gql-e2e-v2|metis|t1|gql-e2e-v2|GitHub|faros-ai",
              "name": "metis",
              "organizationId": "t1|gql-e2e-v2|GitHub|faros-ai"
            },
            {
              "id": "t1|gql-e2e-v2|hermes|t1|gql-e2e-v2|GitHub|faros-ai",
              "name": "hermes",
              "organizationId": "t1|gql-e2e-v2|GitHub|faros-ai"
            }
          ]
        }
      }
    }`);
    const res3 = JSON.parse(`
    {
      "data": {
        "insert_vcs_Branch": {
          "returning": [
            {
              "id": "t1|gql-e2e-v2|foo|t1|gql-e2e-v2|metis|t1|gql-e2e-v2|GitHub|faros-ai",
              "name": "foo",
              "repositoryId": "t1|gql-e2e-v2|metis|t1|gql-e2e-v2|GitHub|faros-ai"
            },
            {
              "id": "t1|gql-e2e-v2|main|t1|gql-e2e-v2|hermes|t1|gql-e2e-v2|GitHub|faros-ai",
              "name": "main",
              "repositoryId": "t1|gql-e2e-v2|hermes|t1|gql-e2e-v2|GitHub|faros-ai"
            }
          ]
        }
      }
    }`);
    const record1 = JSON.parse(
      '{"name":"foo","uid":"foo","repository":{"name":"metis","uid":"metis",' +
      '"organization":{"uid":"faros-ai","source":"GitHub"}},"source":"GitHub"}'
    );
    const record2 = JSON.parse(
      '{"name":"main","uid":"main","repository":{"name":"hermes","uid":"hermes",' +
      '"organization":{"uid":"faros-ai","source":"GitHub"}},"source":"GitHub"}'
    );
    let queries = 0;
    const backend: GraphQLBackend = {
      healthCheck() {
        return Promise.resolve();
      },
      postQuery(query: any) {
        expect(query).toMatchSnapshot();
        queries++;
        if (query.startsWith('mutation { insert_vcs_Organization')) {
          return Promise.resolve(res1);
        } else if (query.startsWith('mutation { insert_vcs_Repository')) {
          return Promise.resolve(res2);
        } else if (query.startsWith('mutation { insert_vcs_Branch')) {
          return Promise.resolve(res3);
        }
        throw new Error('unexpected query ' + query);
      },
    };
    const client = new GraphQLClient(
      pino({name: 'test'}),
      schemaLoader,
      backend,
      10,
      1
    );
    await client.loadSchema();
    await client.writeRecord('vcs_Branch', record1, 'mytestsource');
    await client.writeRecord('vcs_Branch', record2, 'mytestsource');
    await client.flush();
    expect(queries).toEqual(3);
  });
  test('on_conflict update_columns bug', async () => {
    const responses = [
      JSON.parse(`
    {
      "data": {
      "insert_vcs_Organization": {
        "returning": [
          {
            "id": "t1|gql-e2e-v2|GitHub|faros-ai",
            "uid": "faros-ai",
            "source": "GitHub"
            }
          ]
        }
      }
    }`),
      JSON.parse(`
    {
      "data": {
        "insert_vcs_Repository": {
          "returning": [
            {
              "id": "t1|gql-e2e-v2|hermes|t1|gql-e2e-v2|GitHub|faros-ai",
              "name": "hermes",
              "organizationId": "t1|gql-e2e-v2|GitHub|faros-ai"
            }
          ]
        }
      }
    }`),
      JSON.parse(`
    {
      "data": {
        "insert_vcs_Branch": {
          "returning": [
            {
              "id": "t1|gql-e2e-v2|foo|t1|gql-e2e-v2|metis|t1|gql-e2e-v2|GitHub|faros-ai",
              "name": "foo",
              "repositoryId": null
            }
          ]
        }
      }
    }`),
      JSON.parse(`
    {
      "data": {
        "insert_vcs_Branch": {
          "returning": [
            {
              "id": "t1|gql-e2e-v2|main|t1|gql-e2e-v2|hermes|t1|gql-e2e-v2|GitHub|faros-ai",
              "name": "main",
              "repositoryId": "t1|gql-e2e-v2|hermes|t1|gql-e2e-v2|GitHub|faros-ai"
            }
          ]
        }
      }
    }`),
    ];
    const records = [
      JSON.parse('{"name":"foo","uid":"foo"}'),
      JSON.parse(
        '{"name":"main","uid":"main","repository":{"name":"hermes","uid":"hermes",' +
        '"organization":{"uid":"faros-ai","source":"GitHub"}},"source":"GitHub"}'
      ),
    ];
    let queries = 0;
    const backend: GraphQLBackend = {
      healthCheck() {
        return Promise.resolve();
      },
      postQuery(query: any) {
        expect(query).toMatchSnapshot();
        return responses[queries++];
      },
    };
    const client = new GraphQLClient(
      pino({name: 'test'}),
      schemaLoader,
      backend,
      10,
      1
    );
    await client.loadSchema();
    for (const record of records) {
      await client.writeRecord('vcs_Branch', record, 'mytestsource');
    }
    await client.flush();
    expect(queries).toEqual(responses.length);
  });
  test('record with null primary key field', async () => {
    const res1 = JSON.parse(`
    {
      "data": {
      "insert_vcs_Organization": {
        "returning": [
          {
            "id": "t1|gql-e2e-v2|GitHub|faros-ai",
            "uid": "faros-ai",
            "source": null
            }
          ]
        }
      }
    }`);
    // org without source (aka null primary key field)
    const record1 = JSON.parse('{"uid":"faros-ai"}');
    let queries = 0;
    const backend: GraphQLBackend = {
      healthCheck() {
        return Promise.resolve();
      },
      postQuery(query: any) {
        expect(query).toMatchSnapshot();
        queries++;
        if (query.startsWith('mutation { insert_vcs_Organization')) {
          return Promise.resolve(res1);
        }
        throw new Error('unexpected query ' + query);
      },
    };
    const client = new GraphQLClient(
      pino({name: 'test'}),
      schemaLoader,
      backend,
      10,
      1
    );
    await client.loadSchema();
    await client.writeRecord('vcs_Organization', record1, 'mytestsource');
    await client.flush();
    expect(queries).toEqual(1);
  });
  test('record with timestamptz primary key field', async () => {
    const res1 = JSON.parse(`
    {
      "data": {
        "insert_vcs_User": {
          "returning": [
            {
              "id": "65ecc2833915a71fb0157d2b0d3d9e2b0c6de441",
              "refreshedAt": "2023-11-27T21:58:24.728607+00:00",
              "source": "GitHub",
              "uid": "dbruno21"
            }
          ]
        }
      }
    }`);
    const res2 = JSON.parse(`{
      "data": {
        "insert_vcs_Organization": {
          "returning": [
            {
              "id": "d48dfb1908821e827f371cf370964d7131b69f4c",
              "refreshedAt": "2023-11-27T22:01:28.016928+00:00",
              "source": "GitHub",
              "uid": "princode-ar"
            }
          ]
        }
      }
    }`);
    const res3 = JSON.parse(`{
      "data": {
        "insert_vcs_UserTool": {
          "returning": [
            {
              "id": "f1e4d99accb71ba8ac1b8a1204f84b8211909212",
              "refreshedAt": "2023-11-27T22:03:22.424094+00:00",
              "organizationId": "d48dfb1908821e827f371cf370964d7131b69f4c",
              "tool": {
                "detail": "",
                "category": "GitHubCopilot"
              },
              "userId": "65ecc2833915a71fb0157d2b0d3d9e2b0c6de441"
            }
          ]
        }
      }
    }`);
    const res4 = JSON.parse(`{
      "data": {
        "insert_vcs_UserToolUsage": {
          "returning": [
            {
              "id": "191d6b4be221e45bfe12b1821796a9cdb0fc0b15",
              "refreshedAt": "2023-11-27T22:05:13.195912+00:00",
              "usedAt": "2021-10-14T06:53:33+00:00",
              "userToolId": "f1e4d99accb71ba8ac1b8a1204f84b8211909212"
            }
          ]
        }
      }
    }`);
    const responses = [res1, res2, res3, res4];
    const record1 = JSON.parse(
      '{"userTool":{"user":{"uid":"dbruno21","source":"GitHub"},' +
      '"organization":{"uid":"princode-ar","source":"GitHub"},' +
      '"tool":{"category":"GitHubCopilot","detail":""}},"usedAt":"2021-10-14T00:53:33-06:00"}'
    );
    let queries = 0;
    const backend: GraphQLBackend = {
      healthCheck() {
        return Promise.resolve();
      },
      postQuery(query: any) {
        expect(query).toMatchSnapshot();
        return Promise.resolve(responses[queries++]);
      },
    };
    const client = new GraphQLClient(
      pino({name: 'test'}),
      schemaLoader,
      backend,
      10,
      1
    );
    await client.loadSchema();
    await client.writeRecord('vcs_UserToolUsage', record1, 'mytestsource');
    await client.flush();
    expect(queries).toEqual(4);
  });
  test('mergeByPrimaryKey', () => {
    const users = [
      {
        uid: 'tovbinm',
        name: 'tovbinm',
        htmlUrl: 'https://github.com/tovbinm',
        type: {category: 'User', detail: 'user'},
        source: 'GitHub',
        origin: 'mytestsource',
      },
      {uid: 'tovbinm', source: 'GitHub', origin: 'mytestsource2'},
      {
        uid: 'vitalyg',
        name: 'vitalyg',
        htmlUrl: 'https://github.com/vitalyg',
        type: {category: 'User', detail: 'user'},
        source: 'GitHub',
        origin: 'mytestsource',
      },
      {
        uid: 'vitalyg',
        source: 'GitHub',
        origin: 'mytestsource',
        type: {foo: 'bar'},
      },
      {
        uid: 'vitalyg',
        source: null,
        origin: 'mytestsource',
        type: {foo: 'bar'},
      },
      {
        uid: 'vitalyg',
        source: null,
        name: 'vitality',
      },
      {
        uid: 'jeniii',
        name: null,
        email: null,
        htmlUrl: 'https://github.com/jeniii',
      },
      {
        uid: 'jeniii',
        name: 'some-name',
        email: 'some-email',
        htmlUrl: 'https://github.com/jeniii',
      },
    ];
    const primaryKeys = ['uid', 'source'];
    expect(mergeByPrimaryKey(users, primaryKeys)).toMatchSnapshot();
  });
  test('mergeByPrimaryKey - object value', () => {
    const objs = [
      {
        uid: 'tovbinm',
        type: {category: 'c1', detail: 'd1'},
        origin: 'c1d1',
      },
      {
        uid: 'tovbinm',
        type: {category: 'c1', detail: 'd1'},
        origin: 'c1d1-2',
      },
      {
        uid: 'tovbinm',
        type: {category: 'c1', detail: 'd2'},
        origin: 'c1d2',
      },
    ];
    const primaryKeys = ['uid', 'type'];
    expect(mergeByPrimaryKey(objs, primaryKeys)).toMatchSnapshot();
  });
  test('self-referent model', async () => {
    const responses = [
      // #1
      JSON.parse(`  
      {
        "data": {
          "insert_org_Employee": {
            "returning": [
              {
                "id": "t1|gql-e2e-v2|7",
                "uid": "7"
              },
              {
                "id": "t1|gql-e2e-v2|9",
                "uid": "9"
              }
            ]
          }
        }
      }`),
      // #2
      JSON.parse(`  
      {
        "data": {
          "insert_org_Employee": {
            "returning": [
              {
                "id": "t1|gql-e2e-v2|9",
                "uid": "9"
              }
            ]
          }
        }
      }`),
      // #3
      JSON.parse(`
      {
        "data": {
          "insert_org_Employee": {
            "returning": [
              {
                "id": "t1|gql-e2e-v2|10",
                "uid": "10"
              },
              {
                "id": "t1|gql-e2e-v2|8",
                "uid": "8"
              },
              {
                "id": "t1|gql-e2e-v2|7",
                "uid": "7"
              }
            ]
          }
        }
      }`),
    ];
    const records = [
      JSON.parse('{"uid":"10","manager":{"uid":"7"},"source":"BambooHR"}'),
      JSON.parse('{"uid":"8","manager":{"uid":"9"},"source":"BambooHR"}'),
      JSON.parse('{"uid":"7","manager":{"uid":"9"},"source":"BambooHR"}'),
      JSON.parse('{"uid":"9","source":"BambooHR"}'),
    ];
    let queries = 0;
    const backend: GraphQLBackend = {
      healthCheck() {
        return Promise.resolve();
      },
      postQuery(query: any) {
        expect(query).toMatchSnapshot();
        return responses[queries++];
      },
    };
    const client = new GraphQLClient(
      pino({name: 'test'}),
      schemaLoader,
      backend,
      10,
      1
    );
    await client.loadSchema();
    for (const rec of records) {
      await client.writeRecord('org_Employee', rec, 'mytestsource');
    }
    await client.flush();
    expect(queries).toEqual(responses.length);
  });
  test('update as upsert', async () => {
    const responses: any[] = [
      {
        data: {
          insert_vcs_Organization: {
            returning: [
              {
                id: '4d1025a2cfb95b311b9871a49de3a56bf594beee',
                source: 'Bitbucket',
                uid: 'playg',
              },
            ],
          },
        },
      },
      {
        data: {
          insert_vcs_Repository: {
            returning: [
              {
                id: 'f9b8248bfcbd563eb23d05a8b1c188a873de787e',
                name: 'repo1',
                organizationId: '4d1025a2cfb95b311b9871a49de3a56bf594beee',
              },
            ],
          },
        },
      },
      {
        data: {
          insert_vcs_Commit: {
            returning: [
              {
                id: 'c9edcbbadfd386d367b8a5d6fd33e04937f5ff34',
                repositoryId: 'f9b8248bfcbd563eb23d05a8b1c188a873de787e',
                sha: 'b500332b58c74fc15302c8961e54facf66c16c44',
              },
            ],
          },
        },
      },
      {
        data: {
          insert_vcs_PullRequest: {
            returning: [
              {
                id: '601bfb71ffa7cac5059940af2508dbce01d023df',
                number: 2,
                repositoryId: 'f9b8248bfcbd563eb23d05a8b1c188a873de787e',
              },
            ],
          },
        },
      },
      {
        data: {
          m0: {
            id: '601bfb71ffa7cac5059940af2508dbce01d023df',
          },
        },
      },
    ];
    const updateRecord: UpdateRecord = {
      operation: Operation.UPDATE,
      model: 'vcs_PullRequest',
      origin: 'my-transform-origin',
      at: 1683125806803,
      where: {
        number: 2,
        uid: '2',
        repository: {
          uid: 'repo1',
          name: 'repo1',
          organization: {
            uid: 'playg',
            source: 'Bitbucket',
          },
        },
      },
      mask: ['mergeCommit', 'mergedAt'],
      patch: {
        mergeCommit: {
          sha: 'b500332b58c74fc15302c8961e54facf66c16c44',
          uid: 'b500332b58c74fc15302c8961e54facf66c16c44',
          repository: {
            uid: 'repo1',
            name: 'repo1',
            organization: {
              uid: 'playg',
              source: 'Bitbucket',
            },
          },
        },
        mergedAt: '2022-09-21T03:00:27.505Z',
      },
    };
    const records: {model: string; origin: string; data: any}[] = [
      {
        model: 'vcs_PullRequest',
        origin: 'my-origin',
        data: JSON.parse(
          '{"number":2,"uid":"2","repository":{"name":"repo1","uid":"repo1",' +
          '"organization":{"uid":"playg","source":"Bitbucket"}}}'
        ),
      },
      {
        model: 'vcs_Commit',
        origin: 'my-origin',
        data: JSON.parse(
          '{"sha":"b500332b58c74fc15302c8961e54facf66c16c44","uid":"b500332b58c74fc15302c8961e54facf66c16c44",' +
          '"repository":{"name":"repo1","uid":"repo1","organization":{"uid":"playg","source":"Bitbucket"}}}'
        ),
      },
    ];
    let queries = 0;
    const backend: GraphQLBackend = {
      healthCheck() {
        return Promise.resolve();
      },
      postQuery(query: any) {
        expect(query).toMatchSnapshot();
        return responses[queries++];
      },
    };
    const client = new GraphQLClient(
      pino({name: 'test'}),
      schemaLoader,
      backend,
      10,
      1
    );
    await client.loadSchema();
    for (const rec of records) {
      await client.writeRecord(rec.model, rec.data, rec.origin);
    }
    await client.writeTimestampedRecord(updateRecord);
    await client.flush();
    expect(queries).toEqual(responses.length);
  });
  test('allow upsert null values', async () => {
    const responses = [
      JSON.parse(`
        {
          "data": {
            "insert_vcs_Commit": {
              "returning": [
                {
                  "id": "1603f9d5f6a4d5e5f21c7251a5fc31af20ec0eb3",
                  "refreshedAt": "2023-06-21T15:20:37.611395+00:00",
                  "repositoryId": null,
                  "sha": "c2"
                }
              ]
            }
          }
        }
      `),
    ];
    const records = [JSON.parse('{"sha":"c2","author":null, "message":null}')];
    let queries = 0;
    const backend: GraphQLBackend = {
      healthCheck() {
        return Promise.resolve();
      },
      postQuery(query: any) {
        expect(query).toMatchSnapshot();
        return responses[queries++];
      },
    };
    const client = new GraphQLClient(
      pino({name: 'test'}),
      schemaLoader,
      backend,
      10,
      1
    );
    await client.loadSchema();
    for (const rec of records) {
      await client.writeRecord('vcs_Commit', rec, 'mytestsource');
    }
    await client.flush();
    expect(queries).toEqual(responses.length);
  });
  test('nil uid', async () => {
    const responses = [
      JSON.parse(`
        {
          "data": {
            "insert_vcs_Organization": {
              "returning": [
                {
                  "id": "6183747fc59ecd1e8a4d7ebdde6f1e63a8c96468",
                  "refreshedAt": "2023-06-21T18:48:36.240969+00:00",
                  "source": null,
                  "uid": "u1"
                },
                {
                  "id": "87abe37abf99a7946269cc490de66c134d20c68f",
                  "refreshedAt": "2023-06-21T18:48:36.240969+00:00",
                  "source": null,
                  "uid": "u2"
                }
              ]
            }
          }
        }
      `),
    ];
    let queries = 0;
    const backend: GraphQLBackend = {
      healthCheck() {
        return Promise.resolve();
      },
      postQuery(query: any) {
        expect(query).toMatchSnapshot();
        return responses[queries++];
      },
    };
    const client = new GraphQLClient(
      pino({name: 'test'}),
      schemaLoader,
      backend,
      10,
      1
    );
    await client.loadSchema();
    await client.writeRecord('vcs_Organization', {uid: 'u1'}, 'mytestsource');
    await expect(
      client.writeRecord('vcs_Organization', {uid: null}, 'mytestsource')
    ).rejects.toThrow(
      'cannot upsert null or undefined uid for model vcs_Organization with keys {"uid":null}'
    );
    await client.writeRecord('vcs_Organization', {uid: 'u2'}, 'mytestsource');
    await client.flush();
    expect(queries).toEqual(responses.length);
  });
  test('undefined field', async () => {
    const responses = [
      JSON.parse(`
        {
          "data": {
            "insert_vcs_Organization": {
              "returning": [
                {
                  "id": "id1",
                  "refreshedAt": "2023-06-21T18:48:36.240969+00:00",
                  "source": null,
                  "uid": "u1"
                }
              ]
            }
          }
        }
      `),
      JSON.parse(`
        {
          "data": {
            "insert_vcs_Organization": {
              "returning": [
                {
                  "id": "id2",
                  "refreshedAt": "2023-06-21T18:48:36.240969+00:00",
                  "source": null,
                  "uid": "u2"
                },
                {
                  "id": "id3",
                  "refreshedAt": "2023-06-21T18:48:36.240969+00:00",
                  "source": null,
                  "uid": "u3"
                }
              ]
            }
          }
        }
      `),
    ];
    let queries = 0;
    const backend: GraphQLBackend = {
      healthCheck() {
        return Promise.resolve();
      },
      postQuery(query: any) {
        expect(query).toMatchSnapshot();
        return responses[queries++];
      },
    };
    const client = new GraphQLClient(
      pino({name: 'test'}),
      schemaLoader,
      backend,
      10,
      1
    );
    await client.loadSchema();
    await client.writeRecord('vcs_Organization', {uid: 'u1', htmlUrl: undefined}, 'mytestsource');
    await client.writeRecord('vcs_Organization', {uid: 'u2', htmlUrl: null}, 'mytestsource');
    await client.writeRecord('vcs_Organization', {uid: 'u3', htmlUrl: 'foo://bar'}, 'mytestsource');
    await client.flush();
    expect(queries).toEqual(responses.length);
  });
  test('upsert same object', async () => {
    const res1 = JSON.parse(`
    {
      "data": {
        "insert_vcs_User": {
          "returning": [
            {
              "id": "0add74f62dd2509722f89e77805409f364c087df",
              "refreshedAt": "2024-01-10T00:17:08.106684+00:00",
              "source": null,
              "uid": "jeniii"
            }
          ]
        }
      }
    }`);
    const responses = [res1];
    const record1 = JSON.parse(
      '{"uid":"jeniii","name":null,"email":null,"htmlUrl":"https://github.com/jeniii"}'
    );
    const record2 = JSON.parse(
      '{"uid":"jeniii","name":"some-name","email":"some-email","htmlUrl":"https://github.com/jeniii"}'
    );
    let queries = 0;
    const backend: GraphQLBackend = {
      healthCheck() {
        return Promise.resolve();
      },
      postQuery(query: any) {
        expect(query).toMatchSnapshot();
        return Promise.resolve(responses[queries++]);
      },
    };
    const client = new GraphQLClient(
      pino({name: 'test'}),
      schemaLoader,
      backend,
      10,
      1
    );
    await client.loadSchema();
    await client.writeRecord('vcs_User', record1, 'mytestsource');
    await client.writeRecord('vcs_User', record2, 'mytestsource');
    await client.flush();
    expect(queries).toEqual(1);
  });
  test('resetData', async () => {
    const responses = [
      JSON.parse(`
        {
          "data": {
            "vcs_Organization": [
              {
                "_id": "00042ddb78c1a5956320e7fbc7ca488517a9caa8",
                "id": "00042ddb78c1a5956320e7fbc7ca488517a9caa8"
              },
              {
                "_id": "0008d73ec6b79910fcbadb7410c4d191e92ce44d",
                "id": "0008d73ec6b79910fcbadb7410c4d191e92ce44d"
              },
              {
                "_id": "0011f5f8600d14dae163a37286aa1cd5e6bf6a71",
                "id": "0011f5f8600d14dae163a37286aa1cd5e6bf6a71"
              }
            ]
          }
        }
      `),
      JSON.parse(`
      {
        "data": {
          "del": {
            "affected_rows": 3
          }
        }
      }`),
      JSON.parse(`
        {
          "data": {
            "vcs_Organization": [
              {
                "_id": "0017bcda1dfcf5b5c2db430849a4bf90f8c51be4",
                "id": "0017bcda1dfcf5b5c2db430849a4bf90f8c51be4"
              },
              {
                "_id": "001d319806cb4e608aec2f47f3a2028c41b64321",
                "id": "001d319806cb4e608aec2f47f3a2028c41b64321"
              }
            ]
          }
        }        
      `),
      JSON.parse(`
      {
        "data": {
          "del": {
            "affected_rows": 2
          }
        }
      }`),
    ];
    let queries = 0;
    const backend: GraphQLBackend = {
      healthCheck() {
        return Promise.resolve();
      },
      postQuery(query: any, variables?: any) {
        expect(query).toMatchSnapshot();
        expect(variables).toMatchSnapshot();
        return Promise.resolve(responses[queries++]);
      },
    };
    const client = new GraphQLClient(
      pino({name: 'test'}),
      schemaLoader,
      backend,
      10,
      1,
      true,
      3
    );
    await client.loadSchema();
    // No records were written, so the full reset must be allowed explicitly
    await client.resetData(
      {getOrigin: () => 'foo'},
      ['vcs_Organization'],
      false,
      {fullResetModels: ['vcs_Organization']}
    );
    expect(queries).toEqual(responses.length);
  });

  function resetClient(
    responses: ReadonlyArray<any>,
    queries: string[],
    logger: any = pino({name: 'test'}),
    updateResetLimit = true
  ): GraphQLClient {
    const backend: GraphQLBackend = {
      healthCheck() {
        return Promise.resolve();
      },
      postQuery(query: any) {
        queries.push(query);
        return Promise.resolve(responses[queries.length - 1]);
      },
    };
    return new GraphQLClient(
      logger,
      schemaLoader,
      backend,
      10,
      1,
      updateResetLimit,
      3
    );
  }

  test('resetData skips models when no records were written', async () => {
    const queries: string[] = [];
    const logger = {info: jest.fn(), debug: jest.fn(), warn: jest.fn()};
    const client = resetClient([], queries, logger);
    await client.loadSchema();
    await client.resetData(
      {getOrigin: () => 'foo'},
      ['vcs_Organization', 'vcs_Repository'],
      false
    );
    expect(queries).toHaveLength(0);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'Skipping reset of 2 model(s): vcs_Organization, vcs_Repository'
      )
    );
  });

  test('resetData only resets full reset models when no records were written', async () => {
    const queries: string[] = [];
    const client = resetClient([{data: {vcs_Organization: []}}], queries);
    await client.loadSchema();
    await client.resetData(
      {getOrigin: () => 'foo'},
      ['vcs_Organization', 'vcs_Repository'],
      false,
      {fullResetModels: ['vcs_Organization', 'vcs_Branch']}
    );
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('vcs_Organization(');
    expect(queries[0]).toContain('refreshedAt: {_lt: "2200-01-01T00:00:00.000Z"}');
  });

  test('resetData resets all models of reset syncs when no records were written', async () => {
    const queries: string[] = [];
    const client = resetClient(
      [{data: {vcs_Repository: []}}, {data: {vcs_Organization: []}}],
      queries
    );
    await client.loadSchema();
    await client.resetData(
      {getOrigin: () => 'foo'},
      ['vcs_Organization', 'vcs_Repository'],
      true
    );
    expect(queries).toHaveLength(2);
    for (const query of queries) {
      expect(query).toContain('refreshedAt: {_lt: "2200-01-01T00:00:00.000Z"}');
      expect(query).toContain('{origin: {_like: "foo__bucket__%"}}');
    }
  });

  test('resetData resets models before the refreshedAt of written records', async () => {
    const queries: string[] = [];
    const client = resetClient(
      [
        {
          data: {
            insert_vcs_User: {
              returning: [
                {
                  id: '0add74f62dd2509722f89e77805409f364c087df',
                  refreshedAt: '2024-01-10T00:17:08.106684+00:00',
                  source: null,
                  uid: 'jeniii',
                },
              ],
            },
          },
        },
        {data: {vcs_Organization: []}},
      ],
      queries
    );
    await client.loadSchema();
    await client.writeRecord('vcs_User', {uid: 'jeniii'}, 'foo');
    await client.resetData(
      {getOrigin: () => 'foo'},
      ['vcs_Organization'],
      false
    );
    expect(queries).toHaveLength(2);
    expect(queries[0]).toContain('insert_vcs_User');
    expect(queries[1]).toContain('vcs_Organization(');
    expect(queries[1]).toContain('refreshedAt: {_lt: "2024-01-10T00:17:08.106Z"}');
  });

  test('resetData does not skip models when the reset limit is not updated', async () => {
    const queries: string[] = [];
    const client = resetClient(
      [{data: {vcs_Organization: []}}],
      queries,
      pino({name: 'test'}),
      false
    );
    await client.loadSchema();
    await client.resetData(
      {getOrigin: () => 'foo'},
      ['vcs_Organization'],
      false
    );
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('vcs_Organization(');
    expect(queries[0]).not.toContain('2200-01-01');
  });

  const writtenUser = {
    data: {
      insert_vcs_User: {
        returning: [
          {
            id: '0add74f62dd2509722f89e77805409f364c087df',
            refreshedAt: '2024-01-10T00:17:08.106684+00:00',
            source: null,
            uid: 'jeniii',
          },
        ],
      },
    },
  };
  const repo1 = {name: 'repo1', organization: {uid: 'org1', source: 'GitHub'}};
  const repo2 = {name: 'repo2', organization: {uid: 'org1', source: 'GitHub'}};

  test('resetChildren deletes stale children of the given parents', async () => {
    const queries: string[] = [];
    const client = resetClient(
      [
        writtenUser,
        {data: {vcs_Branch: [{_id: 'b1', id: 'b1'}, {_id: 'b2', id: 'b2'}]}},
        {data: {del: {affected_rows: 2}}},
      ],
      queries
    );
    await client.loadSchema();
    await client.writeRecord('vcs_User', {uid: 'jeniii'}, 'foo');
    const deleted = await client.resetChildren('vcs_Branch', 'repository', [
      repo1,
      repo2,
    ]);
    expect(deleted).toEqual(2);
    expect(queries).toHaveLength(3);
    for (const query of queries.slice(1)) {
      expect(query).toContain('refreshedAt: {_lt: "2024-01-10T00:17:08.106Z"}');
      expect(query).toContain('repository: {_or: [{name: {_eq: "repo1"}');
      expect(query).toContain('{name: {_eq: "repo2"}');
      expect(query.match(/repository:/g)).toHaveLength(1);
      expect(query).not.toContain('origin');
    }
    expect(queries[1]).toContain('vcs_Branch(');
    expect(queries[2]).toContain('delete_vcs_Branch');
    expect(queries[2]).toContain('id: {_in: ["b1", "b2"]}');
  });

  test('resetChildren queries parents in batches', async () => {
    const queries: string[] = [];
    const client = resetClient(
      [writtenUser, {data: {vcs_Branch: []}}, {data: {vcs_Branch: []}}],
      queries
    );
    await client.loadSchema();
    await client.writeRecord('vcs_User', {uid: 'jeniii'}, 'foo');
    const parents = ['r1', 'r2', 'r3', 'r4'].map((name) => ({...repo1, name}));
    await client.resetChildren('vcs_Branch', 'repository', parents);
    expect(queries).toHaveLength(3);
    expect(queries[1]).toContain('"r3"');
    expect(queries[1]).not.toContain('"r4"');
    expect(queries[2]).toContain('"r4"');
  });

  test('resetChildren skips when no records were written', async () => {
    const queries: string[] = [];
    const logger = {info: jest.fn(), debug: jest.fn(), warn: jest.fn()};
    const client = resetClient([], queries, logger);
    await client.loadSchema();
    const deleted = await client.resetChildren('vcs_Branch', 'repository', [
      repo1,
    ]);
    expect(deleted).toEqual(0);
    expect(queries).toHaveLength(0);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Skipping reset of vcs_Branch children')
    );
  });

  test('primaryKeyOf picks key fields under their reference field', async () => {
    const client = resetClient([], []);
    await client.loadSchema();
    expect(
      client.primaryKeyOf('vcs_Repository', {
        ...repo1,
        description: 'd',
        organization: {...repo1.organization, name: 'Org'},
      })
    ).toEqual(repo1);
    expect(client.primaryKeyOf('vcs_Repository', {name: 'repo1'})).toBeUndefined();
    expect(
      client.primaryKeyOf('vcs_Repository', {
        name: 'repo1',
        organization: {uid: 'org1'},
      })
    ).toBeUndefined();
  });

  test('resetChildren rejects a field that is not a parent reference', async () => {
    const queries: string[] = [];
    const client = resetClient([writtenUser], queries);
    await client.loadSchema();
    await client.writeRecord('vcs_User', {uid: 'jeniii'}, 'foo');
    for (const field of ['repo', 'repositoryId', 'name']) {
      await expect(
        client.resetChildren('vcs_Branch', field, [repo1])
      ).rejects.toThrow('is not a reference of vcs_Branch');
    }
    expect(queries).toHaveLength(0);
  });

  test('resetChildren rejects incomplete parent keys before deleting', async () => {
    const queries: string[] = [];
    const client = resetClient([writtenUser], queries);
    await client.loadSchema();
    await client.writeRecord('vcs_User', {uid: 'jeniii'}, 'foo');
    for (const key of [
      {name: 'repo1'},
      {name: 'repo1', organization: {uid: 'org1'}},
      {organization: repo1.organization},
    ]) {
      await expect(
        client.resetChildren('vcs_Branch', 'repository', [repo1, key])
      ).rejects.toThrow('Incomplete');
    }
    expect(queries).toHaveLength(0);
  });

  test('resetChildren keeps falsy key values in the parent predicate', async () => {
    const queries: string[] = [];
    const client = resetClient(
      [writtenUser, {data: {vcs_Branch: []}}],
      queries
    );
    await client.loadSchema();
    await client.writeRecord('vcs_User', {uid: 'jeniii'}, 'foo');
    await client.resetChildren('vcs_Branch', 'repository', [
      {...repo1, name: ''},
    ]);
    expect(queries[1]).toContain('repository: {_or: [{name: {_eq: ""}');
  });

  test('resetChildren skips when the reset limit is not updated', async () => {
    const queries: string[] = [];
    const client = resetClient(
      [],
      queries,
      {info: jest.fn(), debug: jest.fn(), warn: jest.fn()},
      false
    );
    await client.loadSchema();
    await client.resetChildren('vcs_Branch', 'repository', [repo1]);
    expect(queries).toHaveLength(0);
  });
});

describe('graphql-client write batch updates', () => {
  const schemaLoader: SchemaLoader = {
    async loadSchema(): Promise<Schema> {
      return await fs.readJson('test/resources/hasura-ce-schema.json', {
        encoding: 'utf-8',
      });
    },
  };

  test('update_columns bug', async () => {
    const responses = [
      JSON.parse(`
      {
        "data": {
          "insert_tms_Task_one": {
            "returning": [
              {
                "id": "t1|gql-e2e-v2|7"
              }
            ]
          }
        }
      }`),
    ];
    const records = [
      JSON.parse('{"uid":"9","source":"jira"}'),
      JSON.parse('{"uid":"7","source":"jira"}'),
      JSON.parse(
        '{"uid":"7","parent":{"uid":"9", "source":"jira"},"source":"jira"}'
      ),
    ];
    let queries = 0;
    const backend: GraphQLBackend = {
      healthCheck() {
        return Promise.resolve();
      },
      postQuery(query: any) {
        expect(query).toMatchSnapshot();
        return responses[queries++];
      },
    };
    const client = new GraphQLClient(
      pino({name: 'test'}),
      schemaLoader,
      backend,
      0,
      5
    );
    await client.loadSchema();
    for (const rec of records) {
      await client.writeRecord('tms_Task', rec, 'mytestsource');
    }
    await client.flush();
    expect(queries).toEqual(responses.length);
  });
});

describe('upsert buffer', () => {
  test('basic', () => {
    const buf = new UpsertBuffer();
    buf.add({model: 'm1', object: {}, foreignKeys: {}});
    expect(buf.size()).toEqual(1);
    expect(buf.pop('unknown')).toBeUndefined();
    buf.add({model: 'm2', object: {}, foreignKeys: {}});
    buf.add({model: 'm2', object: {}, foreignKeys: {}});
    expect(buf.size()).toEqual(2);
    expect(buf.pop('m2')?.length).toEqual(2);
    expect(buf.size()).toEqual(1);
    expect(buf.get('m1')?.length).toEqual(1);
    expect(buf.size()).toEqual(1);
    expect(buf.pop('m1')?.length).toEqual(1);
    expect(buf.size()).toEqual(0);
  });
});

describe('graphql-client utilities', () => {
  test('serialize', () => {
    expect(serialize({z: 1, a: 'bar'})).toEqual('a:bar|z:1');
    expect(serialize({})).toEqual('');
  });
  test('strictPick', () => {
    expect(strictPick({z: 0, a: 'bar'}, ['z', 'b'])).toEqual({z: 0, b: 'null'});
    expect(strictPick({z: 1, a: 'bar'}, ['z', 'b'])).toEqual({z: 1, b: 'null'});
    expect(strictPick({z: 1, a: 'bar'}, ['b'])).toEqual({b: 'null'});
    expect(strictPick({a: 1634194413000}, ['a'], {a: 'timestamptz'})).toEqual({
      a: 1634194413000,
    });
    expect(
      strictPick({a: '2021-10-14T00:53:33-06:00'}, ['a'], {
        a: 'timestamptz',
      })
    ).toEqual({a: 1634194413000});
    expect(
      strictPick({a: '2021-10-14T06:53:33+00:00'}, ['a'], {a: 'timestamptz'})
    ).toEqual({a: 1634194413000});
  });
});

describe('toLevels', () => {
  async function expectLevels(upserts: Upsert[]): Promise<void> {
    const iterator = batchIterator(toLevels(upserts), (batch) => {
      return Promise.resolve(batch.map((u) => u.id).sort());
    });
    const res = [];
    for await (const result of iterator) {
      res.push(result);
    }
    expect(res).toMatchSnapshot();
  }

  test('simple chain', async () => {
    const u0: Upsert = {
      id: 'u0',
      model: 'm',
      object: {},
      foreignKeys: {},
    };
    const u1: Upsert = {
      id: 'u1',
      model: 'm',
      object: {},
      foreignKeys: {
        r: u0,
      },
    };
    const u2: Upsert = {
      id: 'u2',
      model: 'm',
      object: {},
      foreignKeys: {
        r: u1,
      },
    };
    await expectLevels([u2]);
    await expectLevels([u1]);
    await expectLevels([u0]);
  });
  test('simple tree', async () => {
    const u0: Upsert = {
      id: 'u0',
      model: 'm',
      object: {},
      foreignKeys: {},
    };
    const u1: Upsert = {
      id: 'u1',
      model: 'm',
      object: {},
      foreignKeys: {},
    };
    const u2: Upsert = {
      id: 'u2',
      model: 'm',
      object: {},
      foreignKeys: {
        l: u0,
        r: u1,
      },
    };
    await expectLevels([u2]);
  });
  test('imbalanced tree', async () => {
    const u0: Upsert = {
      id: 'u0',
      model: 'm',
      object: {},
      foreignKeys: {},
    };
    const u3: Upsert = {
      id: 'u3',
      model: 'm',
      object: {},
      foreignKeys: {},
    };
    const u1: Upsert = {
      id: 'u1',
      model: 'm',
      object: {},
      foreignKeys: {
        r: u3,
      },
    };
    const u2: Upsert = {
      id: 'u2',
      model: 'm',
      object: {},
      foreignKeys: {
        l: u0,
        r: u1,
      },
    };
    await expectLevels([u2]);
  });
  test('ignore other models', async () => {
    const u0: Upsert = {
      id: 'u0',
      model: 'm',
      object: {},
      foreignKeys: {},
    };
    const u3: Upsert = {
      id: 'u3',
      model: 'm',
      object: {},
      foreignKeys: {},
    };
    const u1: Upsert = {
      id: 'u1',
      model: 'm2', // different model type
      object: {},
      foreignKeys: {
        r: u3,
      },
    };
    const u2: Upsert = {
      id: 'u2',
      model: 'm',
      object: {},
      foreignKeys: {
        l: u0,
        r: u1,
      },
    };
    await expectLevels([u2]);
  });
});

describe('groupByKeys', () => {
  const u0a = {id: 'u0a', f1: 'f1a', f2: 'f2a', f3: 'f3a'};
  const u0b = {id: 'u0b', f1: 'f1b', f2: 'f2b', f3: 'f3b'};
  const u1a = {id: 'u1a', f1: 'f1a'};
  const u1b = {id: 'u1b', f1: 'f1b'};
  const u2a = {id: 'u2a', f3: 'f3'};
  const u2b = {id: 'u2b', f3: 'f3'};

  async function expectGroupByKeys(objects: any[]): Promise<void> {
    const iterator = batchIterator(groupByKeys(objects), (batch) => {
      return Promise.resolve(batch.map((u) => u.id).sort());
    });
    const res = [];
    for await (const result of iterator) {
      res.push(result);
    }
    expect(res).toMatchSnapshot();
  }
  test('3 groups of 2', async () => {
    await expectGroupByKeys([u0a, u0b, u1a, u1b, u2a, u2b]);
  });
  test('1 group of 2', async () => {
    await expectGroupByKeys([u0a, u0b]);
  });
  test('2 groups of 1', async () => {
    await expectGroupByKeys([u0a, u1a]);
  });
  test('2 groups of mix', async () => {
    await expectGroupByKeys([u0a, u1a, u1b]);
  });
});

describe('toPostgresArrayLiteral', () => {
  test('strings', () => {
    expect(toPostgresArrayLiteral(['a', 'b', 'c'])).toEqual('{"a","b","c"}');
    expect(toPostgresArrayLiteral(['a', '', 'c'])).toEqual('{"a","","c"}');
    expect(toPostgresArrayLiteral(['a', null, 'c'])).toEqual('{"a",NULL,"c"}');
    expect(toPostgresArrayLiteral(['a', undefined, 'c'])).toEqual(
      '{"a",NULL,"c"}'
    );
  });
  test('numbers', () => {
    expect(toPostgresArrayLiteral([1, 2, 3])).toEqual('{1,2,3}');
    expect(toPostgresArrayLiteral([1, null, 3])).toEqual('{1,NULL,3}');
    expect(toPostgresArrayLiteral([1, undefined, 3])).toEqual('{1,NULL,3}');
    expect(toPostgresArrayLiteral([1, 0, 3])).toEqual('{1,0,3}');
  });
});
